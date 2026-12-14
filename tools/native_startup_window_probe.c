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

static gboolean mapped(GSignalInvocationHint *hint, guint n, const GValue *args, gpointer data) {
    (void)hint; (void)n; (void)data;
    GtkWidget *widget = g_value_get_object(args);
    if (!GTK_IS_APPLICATION_WINDOW(widget)) return TRUE;
    gint64 monotonic = g_get_monotonic_time(), wall = g_get_real_time();
#ifdef GK_MAP_CPU
    g_printerr("GK_STARTUP_CPU %ld %" G_GINT64_FORMAT " %" G_GINT64_FORMAT " %" G_GINT64_FORMAT "\n",
               (long)getpid(), module_started, module_cpu, main_cpu_us());
#endif
    g_printerr("GK_STARTUP_MAP %ld %" G_GINT64_FORMAT " %" G_GINT64_FORMAT " %s\n",
               (long)getpid(), monotonic, wall, G_OBJECT_TYPE_NAME(gtk_widget_get_display(widget)));
    return FALSE;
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
