//! Map the same main window while WebKit is starting up. Only the WSL
//! software path needs the pre-commit draw guard.
use super::{Placement, adjust_frame_position, center_in_work_area, geometry};
use gtk::prelude::*;
use tauri::{AppHandle, WebviewWindowBuilder, utils::config::WindowConfig, window::Color};

/// Let setup build the main window with the final geometry instead of
/// creating it hidden and then waiting for WebKit construction to show it.
pub(crate) fn take_main(windows: &mut [WindowConfig]) -> Option<WindowConfig> {
    let [main] = windows else { return None };
    if main.label != "main"
        || !main.create
        || main.visible
        || main.transparent
        || !main.maximized
        || main.fullscreen
        || !matches!(main.background_color, Some(Color(_, _, _, 255)))
    {
        return None;
    }
    main.create = false;
    Some(main.clone())
}

fn plan(app: &AppHandle, spec: &mut WindowConfig) -> Option<(gtk::Application, Option<Placement>)> {
    let application = gtk::gio::Application::default()?
        .downcast::<gtk::Application>()
        .ok()?;
    let x11 = match gtk::gdk::Display::default()?.type_().name() {
        "GdkX11Display" => true,
        "GdkWaylandDisplay" => false,
        _ => return None,
    };
    // Multiple displays need the actual window to select the right monitor.
    let monitors = app.available_monitors().ok()?;
    let [monitor] = monitors.as_slice() else {
        return None;
    };
    let placement = geometry(monitor)?;
    let scale = monitor.scale_factor();
    place(spec, &placement, scale, x11)?;
    Some((application, x11.then_some(placement)))
}

fn place(spec: &mut WindowConfig, placement: &Placement, scale: f64, x11: bool) -> Option<()> {
    if !scale.is_finite() || scale <= 0.0 {
        return None;
    }
    let size = placement.size.to_logical::<f64>(scale);
    if size.width < spec.min_width.unwrap_or_default()
        || size.height < spec.min_height.unwrap_or_default()
    {
        return None;
    }
    spec.width = size.width;
    spec.height = size.height;
    if x11 {
        let position = center_in_work_area(placement.origin, placement.area, placement.size)
            .to_logical::<f64>(scale);
        spec.x = Some(position.x);
        spec.y = Some(position.y);
    }
    spec.visible = true;
    Some(())
}

pub(crate) fn build(app: &AppHandle, mut spec: WindowConfig) -> tauri::Result<()> {
    let Some((application, x11)) = plan(app, &mut spec) else {
        WebviewWindowBuilder::from_config(app, &spec)?.build()?;
        return Ok(());
    };
    let builder = WebviewWindowBuilder::from_config(app, &spec)?;
    let color = spec.background_color;
    // Only the main application window under construction, not a dialog.
    let handler = application.connect_window_added(move |_, window| {
        if !window.is::<gtk::ApplicationWindow>() {
            return;
        }
        window.maximize();
        if let Some(placement) = &x11 {
            adjust_frame_position(window, placement.origin, placement.area);
            let initial = std::cell::Cell::new(color);
            window.connect_map(move |widget| {
                if let Some(color) = initial.take() {
                    paint_base(widget, color);
                }
            });
        }
    });
    let built = builder.build();
    application.disconnect(handler);
    let window = built?;
    // Losing the optional draw optimization must not fail startup.
    let _ = window.with_webview(|platform| guard_initial_draw(&platform.inner()));
    Ok(())
}

// The X server can expose the surface before GTK's first frame. Fill it
// with the saved page color once, never on a subsequent unminimize.
fn paint_base(window: &gtk::Window, color: Color) {
    use gtk::cairo;
    let Some(surface) = window.window().filter(|w| w.is_viewable()) else {
        return;
    };
    let bounds = cairo::RectangleInt::new(0, 0, surface.width(), surface.height());
    let region = cairo::Region::create_rectangle(&bounds);
    if let Some(frame) = surface.begin_draw_frame(&region) {
        if let Some(context) = frame.cairo_context() {
            let unit = |c| f64::from(c) / 255.0;
            context.set_source_rgb(unit(color.0), unit(color.1), unit(color.2));
            let _ = context.paint();
        }
        surface.end_draw_frame(&frame);
        surface.display().flush();
    }
}

// Drawing an uncommitted software WebView can block the GTK thread for
// 500 ms waiting on a page that doesn't exist yet. Until the first response
// commits, draw just the normal page background. Never mask a loaded page,
// failure or reload; disconnect both hooks even if the first load fails.
fn guard_initial_draw(view: &webkit2gtk::WebView) {
    use std::{cell::Cell, rc::Rc};
    use webkit2gtk::{LoadEvent, WebViewExt};

    if !view.is_loading() {
        return;
    }
    let draw = view.connect_draw(|web_view, context| {
        if !web_view.is_loading() {
            return gtk::glib::Propagation::Proceed;
        }
        let rgba = web_view.background_color();
        context.set_source_rgb(rgba.red(), rgba.green(), rgba.blue());
        let _ = context.paint();
        gtk::glib::Propagation::Stop
    });
    let hooks = Rc::new(Cell::new(None));
    let active = hooks.clone();
    let load = view.connect_load_changed(move |web_view, event| {
        if matches!(event, LoadEvent::Committed | LoadEvent::Finished)
            && let Some((draw, load)) = active.take()
        {
            web_view.disconnect(draw);
            web_view.disconnect(load);
            // Let WebKit invalidate the surface when pixels are available.
            // A forced draw at commit can still enter the same 500 ms wait.
        }
    });
    hooks.set(Some((draw, load)));
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::{PhysicalPosition, PhysicalSize};

    fn main() -> WindowConfig {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        serde_json::from_value(config["app"]["windows"][0].clone()).unwrap()
    }

    #[test]
    fn only_take_the_single_opaque_maximized_main_once() {
        let mut windows = [main()];
        let spec = take_main(&mut windows).unwrap();
        assert!(!windows[0].create && !spec.visible);
        assert!(take_main(&mut windows).is_none());
        let mut multiple = [main(), main()];
        assert!(take_main(&mut multiple).is_none());
        assert!(multiple.iter().all(|w| w.create));
        for change in [
            (|w: &mut WindowConfig| w.visible = true) as fn(&mut WindowConfig),
            |w| w.transparent = true,
            |w| w.maximized = false,
            |w| w.fullscreen = true,
            |w| w.label = "other".into(),
            |w| w.background_color = None,
            |w| w.background_color = Some(Color(0, 0, 0, 0)),
        ] {
            let mut windows = [main()];
            change(&mut windows[0]);
            assert!(take_main(&mut windows).is_none());
            assert!(windows[0].create);
        }
    }

    #[test]
    fn only_position_x11_and_never_reveal_an_invalid_geometry() {
        let layout = Placement {
            origin: PhysicalPosition::new(-3840, 0),
            area: PhysicalSize::new(3840, 2160),
            size: PhysicalSize::new(3264, 1836),
        };
        let mut x = main();
        place(&mut x, &layout, 2.0, true).unwrap();
        assert!(x.visible);
        assert_eq!((x.width, x.height), (1632.0, 918.0));
        assert_eq!((x.x, x.y), (Some(-1776.0), Some(81.0)));
        let mut wayland = main();
        place(&mut wayland, &layout, 2.0, false).unwrap();
        assert!(wayland.visible);
        assert_eq!((wayland.x, wayland.y), (None, None));
        for scale in [0.0, f64::NAN, 4.0] {
            let mut invalid = main();
            assert!(place(&mut invalid, &layout, scale, true).is_none());
            assert!(!invalid.visible);
            assert_eq!(invalid.width, main().width);
        }
    }
}
