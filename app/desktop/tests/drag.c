// A window full of "file": what a file manager is for drag and drop. Compiled and used by ui.test.ts.
#include <gtk/gtk.h>
static void data(GtkWidget *w, GdkDragContext *c, GtkSelectionData *d, guint i, guint t, gpointer uri) {
  gchar *uris[] = {uri, NULL};
  gtk_selection_data_set_uris(d, uris);
}
int main(int argc, char **argv) {
  gtk_init(&argc, &argv);
  GtkWidget *w = gtk_window_new(GTK_WINDOW_TOPLEVEL), *b = gtk_event_box_new();
  gtk_window_set_title(GTK_WINDOW(w), "drag source");
  gtk_window_set_default_size(GTK_WINDOW(w), 120, 80);
  gtk_window_move(GTK_WINDOW(w), 0, 0);
  gtk_container_add(GTK_CONTAINER(w), b);
  gtk_drag_source_set(b, GDK_BUTTON1_MASK, NULL, 0, GDK_ACTION_COPY);
  gtk_drag_source_add_uri_targets(b);
  g_signal_connect(b, "drag-data-get", G_CALLBACK(data), argv[1]);
  gtk_widget_show_all(w);
  gtk_main();
}
