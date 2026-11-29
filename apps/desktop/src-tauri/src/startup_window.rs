use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize};

const WORK_AREA_FRACTION: f64 = 0.85;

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

pub(crate) fn show_main_window(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let display = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
        .or_else(|| window.available_monitors().ok()?.into_iter().next());
    if let Some(monitor) = display {
        let work_area = monitor.work_area();
        if let Some(size) = preferred_size(*monitor.size(), work_area.size)
            && window.set_size(size).is_ok()
        {
            // The hidden window can still report its pre-resize GTK allocation.
            // Position using the requested size, not the current allocation.
            let (origin, area) = if work_area.size.width == 0 || work_area.size.height == 0 {
                (*monitor.position(), *monitor.size())
            } else {
                (work_area.position, work_area.size)
            };
            // Wayland may choose placement itself; sizing is still useful.
            let _ = window.set_position(center_in_work_area(origin, area, size));
        }
    }
    // Always show, even when the display query or resize is unsupported.
    window.show()
}

#[cfg(test)]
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
    fn startup_window_falls_back_when_monitor_information_is_incomplete() {
        let display = PhysicalSize::new(1920, 1080);
        assert_eq!(
            preferred_size(display, PhysicalSize::new(0, 0)),
            preferred_size(display, display)
        );
        assert_eq!(preferred_size(PhysicalSize::new(0, 1080), display), None);
    }
}
