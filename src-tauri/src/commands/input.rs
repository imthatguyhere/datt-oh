//! Low-level input queries the webview cannot answer for itself.

/// Reports whether the primary mouse button is physically held down right now.
///
/// A native window drag (started by pressing a `data-tauri-drag-region` element) swallows the
/// `mouseup`, so the page never learns the button was released unless the pointer moves again. The
/// frontend polls this while a press is active to end its "pressed" and "dragging" visuals promptly.
/// Honours the "swap mouse buttons" setting. Always `false` off Windows.
#[tauri::command]
pub fn is_left_mouse_down() -> bool {
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        extern "system" {
            fn GetAsyncKeyState(v_key: i32) -> i16;
            fn GetSystemMetrics(n_index: i32) -> i32;
        }
        const VK_LBUTTON: i32 = 0x01;
        const VK_RBUTTON: i32 = 0x02;
        const SM_SWAPBUTTON: i32 = 23;

        // SAFETY: both are plain Win32 calls that take integers by value, read global input state,
        // and touch no pointers or memory owned by this program.
        unsafe {
            //=-- With swapped buttons the physical right button is the primary one.
            let key = if GetSystemMetrics(SM_SWAPBUTTON) != 0 {
                VK_RBUTTON
            } else {
                VK_LBUTTON
            };
            //=-- The high bit is set while the key/button is down.
            (GetAsyncKeyState(key) as u16 & 0x8000) != 0
        }
    }
    #[cfg(not(windows))]
    {
        false
    }
}
