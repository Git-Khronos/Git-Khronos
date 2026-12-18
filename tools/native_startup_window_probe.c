// Diagnostic GTK3 module for the extracted performance fixture only.
// Observe the first mapped application window, not painting or presentation.
#ifdef GK_MAP_CPU
#define _GNU_SOURCE
#include <time.h>
#endif
#include <gtk/gtk.h>
#include <stdio.h>
#include <unistd.h>

#ifdef GK_MAP_CPU
static gint64 module_started, module_cpu;

static gint64 main_cpu_us(void) {
    struct timespec stamp;
    if (gettid() != getpid() || clock_gettime(CLOCK_THREAD_CPUTIME_ID, &stamp)) return -1;
    return (gint64)stamp.tv_sec * G_USEC_PER_SEC + stamp.tv_nsec / 1000;
}
#endif

#ifdef GK_MAP_ASSETS
#include <string.h>

// Discover the WebKit signal dynamically; keep the timing probe GTK-only.
static GtkWidget *owned_window;
static guint asset_count;

static gboolean asset_started(GSignalInvocationHint *hint, guint n, const GValue *args, gpointer data) {
    (void)hint; (void)data;
    if (!owned_window || n != 3 || asset_count >= 256) return TRUE;
    GtkWidget *view = g_value_get_object(args);
    if (!GTK_IS_WIDGET(view) || gtk_widget_get_toplevel(view) != owned_window) return TRUE;
    GObject *request = g_value_get_object(args + 2);
    if (!request) return TRUE;
    gchar *uri = NULL;
    g_object_get(request, "uri", &uri, NULL);
    if (!uri) return TRUE;
    // Only local, flat build filenames. Never log full URLs or query strings.
    const gchar *prefixes[] = {"tauri://localhost/", "http://tauri.localhost/", "https://tauri.localhost/"};
    for (guint i = 0; i < G_N_ELEMENTS(prefixes); ++i) {
        if (!g_str_has_prefix(uri, prefixes[i])) continue;
        const gchar *file = uri + strlen(prefixes[i]);
        if (strlen(file) <= 180 && strspn(file, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-") == strlen(file)
            && (g_str_has_suffix(file, ".js") || g_str_has_suffix(file, ".css"))) {
            ++asset_count;
            g_printerr("GK_STARTUP_ASSET %ld %" G_GINT64_FORMAT " %s\n",
                       (long)getpid(), g_get_monotonic_time(), file);
        }
        break;
    }
    g_free(uri);
    return TRUE;
}

// An early top-level map can precede WebKit type registration. Keep the
// map hook until a child maps with the signal available, never resampling
// the window timestamp or accepting assets from a different top-level.
static gboolean waiting_for_webview(void) {
    GType type = g_type_from_name("WebKitWebView");
    guint event = type ? g_signal_lookup("resource-load-started", type) : 0;
    if (!event) return TRUE;
    g_signal_add_emission_hook(event, 0, asset_started, NULL, NULL);
    return FALSE;
}
#endif

static gboolean mapped(GSignalInvocationHint *hint, guint n, const GValue *args, gpointer data) {
    (void)hint; (void)n; (void)data;
    GtkWidget *widget = g_value_get_object(args);
#ifdef GK_MAP_ASSETS
    if (owned_window) return waiting_for_webview();
#endif
    if (!GTK_IS_APPLICATION_WINDOW(widget)) return TRUE;
    gint64 monotonic = g_get_monotonic_time(), wall = g_get_real_time();
#ifdef GK_MAP_CPU
    g_printerr("GK_STARTUP_CPU %ld %" G_GINT64_FORMAT " %" G_GINT64_FORMAT " %" G_GINT64_FORMAT "\n",
               (long)getpid(), module_started, module_cpu, main_cpu_us());
#endif
    g_printerr("GK_STARTUP_MAP %ld %" G_GINT64_FORMAT " %" G_GINT64_FORMAT " %s\n",
               (long)getpid(), monotonic, wall, G_OBJECT_TYPE_NAME(gtk_widget_get_display(widget)));
#ifdef GK_MAP_ASSETS
    owned_window = widget;
    g_object_add_weak_pointer(G_OBJECT(widget), (gpointer *)&owned_window);
    return waiting_for_webview();
#else
    return FALSE;
#endif
}

G_MODULE_EXPORT void gtk_module_init(gint *argc, gchar ***argv) {
#ifdef GK_MAP_CPU
    module_started = g_get_monotonic_time();
    module_cpu = main_cpu_us();
#endif
    (void)argc; (void)argv;
    gpointer widget_class = g_type_class_ref(GTK_TYPE_WIDGET);
    g_signal_add_emission_hook(g_signal_lookup("map", GTK_TYPE_WIDGET), 0, mapped, NULL, NULL);
    g_type_class_unref(widget_class);
}
