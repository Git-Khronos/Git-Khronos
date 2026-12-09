// Diagnostic GTK3 module for the extracted performance fixture only.
// Observe the first mapped application window, not painting or presentation.
#include <gtk/gtk.h>
#include <stdio.h>
#include <unistd.h>

static gboolean mapped(GSignalInvocationHint *hint, guint n, const GValue *args, gpointer data) {
    (void)hint; (void)n; (void)data;
    GtkWidget *widget = g_value_get_object(args);
    if (!GTK_IS_APPLICATION_WINDOW(widget)) return TRUE;
    gint64 monotonic = g_get_monotonic_time(), wall = g_get_real_time();
    g_printerr("GK_STARTUP_MAP %ld %" G_GINT64_FORMAT " %" G_GINT64_FORMAT " %s\n",
               (long)getpid(), monotonic, wall, G_OBJECT_TYPE_NAME(gtk_widget_get_display(widget)));
    return FALSE;
}

G_MODULE_EXPORT void gtk_module_init(gint *argc, gchar ***argv) {
    (void)argc; (void)argv;
    gpointer widget_class = g_type_class_ref(GTK_TYPE_WIDGET);
    g_signal_add_emission_hook(g_signal_lookup("map", GTK_TYPE_WIDGET), 0, mapped, NULL, NULL);
    g_type_class_unref(widget_class);
}
