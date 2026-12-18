use tauri::{AppHandle, Manager};
#[cfg(target_os = "linux")]
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};

#[cfg(target_os = "linux")]
pub(crate) mod software;

#[cfg(target_os = "linux")]
const WORK_AREA_FRACTION: f64 = 0.85;

#[cfg(target_os = "linux")]
fn preferred_size(
    display: PhysicalSize<u32>,
    work_area: PhysicalSize<u32>,
) -> Option<PhysicalSize<u32>> {
    if display.width == 0 || display.height == 0 {
        return None;
    }
    let area = if work_area.width == 0 || work_area.height == 0 {
        display
    } else {
        work_area
    };
    // Fit within the usable area with one multiplier, preserving even a
    // portrait or ultrawide display's aspect ratio. Tauri enforces the
    // window's minimum size on displays too small to honor this preference.
    let scale = WORK_AREA_FRACTION
        * (f64::from(area.width.min(display.width)) / f64::from(display.width))
            .min(f64::from(area.height.min(display.height)) / f64::from(display.height));
    Some(PhysicalSize::new(
        (f64::from(display.width) * scale).round().max(1.0) as u32,
        (f64::from(display.height) * scale).round().max(1.0) as u32,
    ))
}

#[cfg(target_os = "linux")]
fn center_in_work_area(
    origin: PhysicalPosition<i32>,
    area: PhysicalSize<u32>,
    size: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    fn axis(origin: i32, available: u32, requested: u32) -> i32 {
        origin.saturating_add((available.saturating_sub(requested) / 2) as i32)
    }
    PhysicalPosition::new(
        axis(origin.x, area.width, size.width),
        axis(origin.y, area.height, size.height),
    )
}

#[cfg(target_os = "linux")]
fn prepare_placement(
    window: &WebviewWindow,
    origin: PhysicalPosition<i32>,
    area: PhysicalSize<u32>,
    requested: PhysicalSize<u32>,
) {
    use gtk::prelude::*;

    let Ok(native) = window.gtk_window() else {
        return;
    };
    // GTK Wayland cannot position a top-level window. Also respect other
    // backends that don't expose desktop coordinates.
    if native.display().type_().name() != "GdkX11Display" {
        return;
    }

    let _ = window.set_position(center_in_work_area(origin, area, requested));
    adjust_frame_position(native.upcast_ref(), origin, area);
}

#[cfg(target_os = "linux")]
fn adjust_frame_position(
    native: &gtk::Window,
    origin: PhysicalPosition<i32>,
    area: PhysicalSize<u32>,
) {
    use gtk::{glib::ControlFlow, prelude::*};

    // The X11 window manager can only supply the frame extent after mapping.
    // Correct once on the first frame; never recenter on reposition or focus.
    native.add_tick_callback(move |native, _| {
        if let Some(surface) = native.window()
            && !surface.state().intersects(
                gtk::gdk::WindowState::MAXIMIZED
                    | gtk::gdk::WindowState::FULLSCREEN
                    | gtk::gdk::WindowState::ICONIFIED,
            )
        {
            let frame = surface.frame_extents();
            if frame.width() > 0 && frame.height() > 0 {
                let scale = f64::from(native.scale_factor());
                let size =
                    tauri::LogicalSize::new(frame.width(), frame.height()).to_physical(scale);
                let (x, y) = center_in_work_area(origin, area, size)
                    .to_logical::<i32>(scale)
                    .into();
                if (frame.x(), frame.y()) != (x, y) {
                    native.move_(x, y);
                }
            }
        }
        ControlFlow::Break
    });
}

#[cfg(target_os = "linux")]
fn watch_wsl_display(window: &WebviewWindow, native: &gtk::ApplicationWindow) {
    use gtk::prelude::*;
    use tauri::Emitter;

    if !crate::display_environment::running_under_wsl() {
        return;
    }
    let Some(screen) = WidgetExt::screen(native) else {
        return;
    };
    let notify = {
        let handle = window.app_handle().clone();
        move || {
            let _ = handle.emit_to("main", "wsl-display-changed", ());
        }
    };
    let monitors = screen.connect_monitors_changed({
        let notify = notify.clone();
        move |_| notify()
    });
    let size = screen.connect_size_changed({
        let notify = notify.clone();
        move |_| notify()
    });
    native.connect_scale_factor_notify(move |_| notify());
    let handlers = std::cell::Cell::new(Some((monitors, size)));
    native.connect_destroy(move |_| {
        if let Some((monitors, size)) = handlers.take() {
            screen.disconnect(monitors);
            screen.disconnect(size);
        }
    });
}

#[cfg(target_os = "linux")]
struct Placement {
    origin: PhysicalPosition<i32>,
    area: PhysicalSize<u32>,
    size: PhysicalSize<u32>,
}

#[cfg(target_os = "linux")]
fn geometry(monitor: &tauri::Monitor) -> Option<Placement> {
    let work_area = monitor.work_area();
    let size = preferred_size(*monitor.size(), work_area.size)?;
    let (origin, area) = if work_area.size.width == 0 || work_area.size.height == 0 {
        (*monitor.position(), *monitor.size())
    } else {
        (work_area.position, work_area.size)
    };
    Some(Placement { origin, area, size })
}

#[cfg(target_os = "linux")]
fn prepare_linux_startup(window: &WebviewWindow) {
    let display = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
        .or_else(|| window.available_monitors().ok()?.into_iter().next());
    if let Some(placement) = display.as_ref().and_then(geometry)
        && window.set_size(placement.size).is_ok()
    {
        prepare_placement(window, placement.origin, placement.area, placement.size);
    }

    // Tao can defer the configured maximization until GTK has drawn a
    // normal frame. Apply the same state natively before mapping instead.
    if let Ok(native) = window.gtk_window() {
        use gtk::prelude::*;
        native.maximize();
    }
}

pub(crate) fn show_main_window(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::*;
        if let Ok(native) = window.gtk_window() {
            watch_wsl_display(&window, &native);
            if native.is_visible() {
                return Ok(());
            }
        }
        prepare_linux_startup(&window);
    }
    // On Windows and macOS, the native builder has already configured the
    // maximized state. Resizing or moving now can undo that state.
    window.show()
}

#[cfg(test)]
#[test]
fn desktop_config_starts_maximized_not_fullscreen() {
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let main = config["app"]["windows"]
        .as_array()
        .unwrap()
        .iter()
        .find(|window| window["label"] == "main")
        .unwrap();
    assert_eq!(main["maximized"], true);
    assert_eq!(main["fullscreen"], false);
    assert_eq!(main["visible"], false);
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn startup_window_uses_one_scale_for_landscape_and_portrait() {
        for (display, expected) in [
            ((2496, 1664), (2122, 1414)),
            ((1664, 2496), (1414, 2122)),
            ((1920, 1080), (1632, 918)),
        ] {
            let display = PhysicalSize::new(display.0, display.1);
            assert_eq!(
                preferred_size(display, display),
                Some(PhysicalSize::new(expected.0, expected.1))
            );
        }
    }

    #[test]
    fn startup_window_fits_the_work_area_without_stretching() {
        assert_eq!(
            preferred_size(PhysicalSize::new(1920, 1080), PhysicalSize::new(1920, 1000)),
            Some(PhysicalSize::new(1511, 850))
        );
    }

    #[test]
    fn startup_placement_uses_the_requested_dimensions_and_monitor_origin() {
        assert_eq!(
            center_in_work_area(
                PhysicalPosition::new(0, 0),
                PhysicalSize::new(1920, 1080),
                PhysicalSize::new(1632, 918),
            ),
            PhysicalPosition::new(144, 81),
        );
        assert_eq!(
            center_in_work_area(
                PhysicalPosition::new(-1600, 32),
                PhysicalSize::new(1600, 1960),
                PhysicalSize::new(1360, 1700),
            ),
            PhysicalPosition::new(-1480, 162),
        );
        assert_eq!(
            center_in_work_area(
                PhysicalPosition::new(10, 20),
                PhysicalSize::new(640, 480),
                PhysicalSize::new(780, 560),
            ),
            PhysicalPosition::new(10, 20),
        );
    }

    #[test]
    fn startup_placement_centers_the_frame_instead_of_the_content() {
        let origin = PhysicalPosition::new(-1920, 0);
        let area = PhysicalSize::new(1920, 1040);
        let content = PhysicalSize::new(1572, 884);
        let frame = PhysicalSize::new(1574, 909);

        assert_eq!(
            center_in_work_area(origin, area, content),
            PhysicalPosition::new(-1746, 78),
        );
        assert_eq!(
            center_in_work_area(origin, area, frame),
            PhysicalPosition::new(-1747, 65),
        );
    }

    #[test]
    fn startup_window_falls_back_when_monitor_information_is_incomplete() {
        let display = PhysicalSize::new(1920, 1080);
        assert_eq!(
            preferred_size(display, PhysicalSize::new(0, 0)),
            preferred_size(display, display)
        );
        assert_eq!(preferred_size(PhysicalSize::new(0, 1080), display), None);
    }
}
