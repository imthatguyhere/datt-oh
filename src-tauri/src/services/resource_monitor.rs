//! Samples CPU, memory and GPU usage for this app (the main process and every process it started,
//! such as the WebView2 processes) and for the whole machine, for the footer usage badges.

use std::collections::HashSet;
use std::sync::Mutex;

use serde::Serialize;
use sysinfo::{Pid, ProcessesToUpdate, System};

/// One usage sample. Percentages are of the whole machine (0-100); memory is in bytes.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceUsage {
    /// CPU used by this app and its subprocesses, as a percentage of all logical cores.
    pub cpu_app: f32,
    /// CPU used by the whole machine.
    pub cpu_total: f32,
    /// Working-set memory of this app and its subprocesses, in bytes.
    pub ram_app: u64,
    /// Memory in use on the whole machine, in bytes.
    pub ram_total: u64,
    /// Installed (total) memory of the machine, in bytes.
    pub ram_capacity: u64,
    /// GPU use of this app and its subprocesses, or `None` when GPU counters are unavailable.
    pub gpu_app: Option<f32>,
    /// GPU use of the whole machine, or `None` when GPU counters are unavailable.
    pub gpu_total: Option<f32>,
}

/// Holds the long-lived samplers. CPU percentages are computed between two refreshes, so the same
/// instance must be reused from one sample to the next.
pub struct ResourceMonitor {
    /// Sampler state; locked for the duration of each sample.
    inner: Mutex<Inner>,
}

/// State guarded by the monitor's mutex.
struct Inner {
    /// Process, CPU and memory sampler. `None` if the platform could not provide one, in which case
    /// every sample is empty.
    sys: Option<System>,
    /// Windows GPU performance counters, if they could be opened.
    #[cfg(windows)]
    gpu: Option<gpu::GpuCounter>,
}

/// Construction and sampling for [`ResourceMonitor`].
impl ResourceMonitor {
    /// Creates the monitor and takes a first reading, so the first real sample has a baseline.
    pub fn new() -> Self {
        let sys = System::new().ok().map(|mut sys| {
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            sys.refresh_processes(ProcessesToUpdate::All, true);
            sys
        });
        Self {
            inner: Mutex::new(Inner {
                sys,
                #[cfg(windows)]
                gpu: gpu::GpuCounter::open(),
            }),
        }
    }

    /// Takes a sample. The first one after startup reports 0 % CPU/GPU (there is no earlier reading
    /// to compare against).
    pub fn sample(&self) -> ResourceUsage {
        //=-- A poisoned lock only means an earlier sample panicked; the data is still usable.
        let mut inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());

        let Inner {
            sys,
            #[cfg(windows)]
            gpu,
        } = &mut *inner;
        let Some(sys) = sys.as_mut() else {
            return ResourceUsage {
                cpu_app: 0.0,
                cpu_total: 0.0,
                ram_app: 0,
                ram_total: 0,
                ram_capacity: 0,
                gpu_app: None,
                gpu_total: None,
            };
        };

        sys.refresh_cpu_usage();
        sys.refresh_memory();
        sys.refresh_processes(ProcessesToUpdate::All, true);

        let tree = process_tree(sys, Pid::from_u32(std::process::id()));
        let cores = sys.cpus().len().max(1) as f32;

        let mut cpu_app = 0.0_f32;
        let mut ram_app = 0_u64;
        for pid in &tree {
            if let Some(p) = sys.process(*pid) {
                cpu_app += p.cpu_usage();
                ram_app += p.memory();
            }
        }
        //=-- sysinfo reports per-process CPU relative to one core; scale it to the whole machine.
        let cpu_app = (cpu_app / cores).clamp(0.0, 100.0);
        let cpu_total = sys.global_cpu_usage().clamp(0.0, 100.0);
        let ram_total = sys.used_memory();
        let ram_capacity = sys.total_memory();

        #[cfg(windows)]
        let (gpu_app, gpu_total) = {
            let pids: HashSet<u32> = tree.iter().map(|p| p.as_u32()).collect();
            match gpu.as_ref().and_then(|g| g.sample(&pids)) {
                Some((app, total)) => (Some(app), Some(total)),
                None => (None, None),
            }
        };
        #[cfg(not(windows))]
        let (gpu_app, gpu_total): (Option<f32>, Option<f32>) = (None, None);

        ResourceUsage {
            cpu_app,
            cpu_total,
            ram_app,
            ram_total,
            ram_capacity,
            gpu_app,
            gpu_total,
        }
    }
}

/// Collects `root` and every process descended from it.
fn process_tree(sys: &System, root: Pid) -> HashSet<Pid> {
    let mut tree: HashSet<Pid> = HashSet::from([root]);
    //=-- Repeat until a pass adds nothing, so grandchildren found before their parents still count.
    loop {
        let before = tree.len();
        for (pid, process) in sys.processes() {
            if let Some(parent) = process.parent() {
                if tree.contains(&parent) {
                    tree.insert(*pid);
                }
            }
        }
        if tree.len() == before {
            break;
        }
    }
    tree
}

/// GPU utilisation from the Windows "GPU Engine" performance counters (the same data Task Manager
/// shows). Not available on every machine; callers treat a missing counter as "no GPU data".
#[cfg(windows)]
mod gpu {
    use std::collections::{HashMap, HashSet};

    use windows::core::w;
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhOpenQueryW, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
        PDH_MORE_DATA,
    };

    /// An open PDH query with a wildcard `GPU Engine(*)\Utilization Percentage` counter.
    pub struct GpuCounter {
        /// PDH query handle, closed on drop.
        query: PDH_HQUERY,
        /// Handle of the wildcard GPU Engine counter added to `query`.
        counter: PDH_HCOUNTER,
    }

    //=-- SAFETY: PDH handles are process-wide tokens, not tied to the creating thread. The owning
    //=-- `ResourceMonitor` only touches them while holding its mutex, so use is never concurrent.
    unsafe impl Send for GpuCounter {}

    /// Opening and sampling the GPU counter.
    impl GpuCounter {
        /// Opens the counter and takes a priming reading. `None` if the counter does not exist.
        pub fn open() -> Option<Self> {
            let mut query = PDH_HQUERY::default();
            let mut counter = PDH_HCOUNTER::default();
            //=-- SAFETY: plain PDH calls with valid out-pointers to locals; handles are closed in Drop.
            unsafe {
                if PdhOpenQueryW(windows::core::PCWSTR::null(), 0, &mut query) != 0 {
                    return None;
                }
                if PdhAddEnglishCounterW(
                    query,
                    w!("\\GPU Engine(*)\\Utilization Percentage"),
                    0,
                    &mut counter,
                ) != 0
                {
                    PdhCloseQuery(query);
                    return None;
                }
                //=-- Rate counters need two readings; this is the first.
                PdhCollectQueryData(query);
            }
            Some(Self { query, counter })
        }

        /// Reads GPU use as `(this app, whole machine)` percentages.
        ///
        /// Like Task Manager, each physical engine's load is the sum over processes, and the GPU
        /// figure is the busiest engine. `ours` is the set of this app's process ids.
        pub fn sample(&self, ours: &HashSet<u32>) -> Option<(f32, f32)> {
            let mut total: HashMap<String, f64> = HashMap::new();
            let mut app: HashMap<String, f64> = HashMap::new();

            //=-- SAFETY: the buffer is sized by PDH itself (first call reports the size, second fills
            //=-- it) and 8-byte aligned; items are only read within `count` entries of that buffer.
            unsafe {
                if PdhCollectQueryData(self.query) != 0 {
                    return None;
                }
                let mut size: u32 = 0;
                let mut count: u32 = 0;
                let status = PdhGetFormattedCounterArrayW(
                    self.counter,
                    PDH_FMT_DOUBLE,
                    &mut size,
                    &mut count,
                    None,
                );
                if status != PDH_MORE_DATA || size == 0 {
                    return None;
                }
                let mut buf: Vec<u64> = vec![0; (size as usize).div_ceil(8)];
                let items_ptr = buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
                let status = PdhGetFormattedCounterArrayW(
                    self.counter,
                    PDH_FMT_DOUBLE,
                    &mut size,
                    &mut count,
                    Some(items_ptr),
                );
                if status != 0 {
                    return None;
                }
                let items = std::slice::from_raw_parts(items_ptr, count as usize);
                for item in items {
                    //=-- CStatus 0 (valid) and 1 (new data) are usable readings.
                    if item.FmtValue.CStatus > 1 {
                        continue;
                    }
                    let Ok(name) = item.szName.to_string() else {
                        continue;
                    };
                    //=-- Instance names look like `pid_1234_luid_0x..._phys_0_eng_0_engtype_3D`.
                    let Some((pid, engine)) = parse_instance(&name) else {
                        continue;
                    };
                    let value = item.FmtValue.Anonymous.doubleValue;
                    *total.entry(engine.to_string()).or_default() += value;
                    if ours.contains(&pid) {
                        *app.entry(engine.to_string()).or_default() += value;
                    }
                }
            }

            //=-- Highest per-engine total in the map, clamped to 0-100.
            let busiest = |m: &HashMap<String, f64>| -> f32 {
                m.values().cloned().fold(0.0_f64, f64::max).clamp(0.0, 100.0) as f32
            };
            Some((busiest(&app), busiest(&total)))
        }
    }

    /// Closes the PDH query (which also releases its counter) when the counter is dropped.
    impl Drop for GpuCounter {
        /// Closes the PDH query handle exactly once.
        fn drop(&mut self) {
            //=-- SAFETY: `query` was opened by PdhOpenQueryW and is closed exactly once here.
            unsafe {
                PdhCloseQuery(self.query);
            }
        }
    }

    /// Splits a GPU Engine instance name into its process id and the engine it ran on.
    ///
    /// # Arguments
    /// * `name` - Instance name such as `pid_1234_luid_0x0_0xF2A4_phys_0_eng_0_engtype_3D`.
    ///
    /// # Returns
    /// `(pid, engine)` where `engine` is everything after the pid, or `None` if it does not parse.
    fn parse_instance(name: &str) -> Option<(u32, &str)> {
        let rest = name.strip_prefix("pid_")?;
        let (pid, engine) = rest.split_once('_')?;
        Some((pid.parse().ok()?, engine))
    }
}
