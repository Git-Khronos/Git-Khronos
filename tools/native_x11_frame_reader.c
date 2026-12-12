/* Diagnostic only: a tiny root-window readback in a runner-owned Xvfb. */
#define _POSIX_C_SOURCE 200809L
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <errno.h>
#include <inttypes.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

enum { CELL = 32, STRIP = 2 * CELL + 1, LIMIT = 6000 };
struct sample { int64_t begin, end; int state; };
static struct sample samples[LIMIT];
static volatile sig_atomic_t stopped;

static void stop(int unused) { (void)unused; stopped = 1; }

static int64_t ns(clockid_t clock) {
    struct timespec time;
    if (clock_gettime(clock, &time)) { perror("clock_gettime"); exit(2); }
    return time.tv_sec * INT64_C(1000000000) + time.tv_nsec;
}

static int state_at(XImage *img, int x, int y, const Visual *visual) {
    unsigned long cyan = visual->green_mask | visual->blue_mask;
    unsigned long white = visual->red_mask | cyan;
    if (XGetPixel(img, x, y) != cyan) return -1;
    unsigned long left = XGetPixel(img, x + CELL, y);
    unsigned long right = XGetPixel(img, x + 2 * CELL, y);
    if (left == 0 && right == white) return 0;
    if (left == white && right == 0) return 1;
    return -1;
}

int main(int argc, char **argv) {
    if (argc != 2 && argc != 4) return 2;
    Display *display = XOpenDisplay(argv[1]);
    if (!display) { fputs("could not connect to owned display\n", stderr); return 2; }
    int screen = DefaultScreen(display);
    Window root = RootWindow(display, screen);
    const Visual *visual = DefaultVisual(display, screen);
    int w = DisplayWidth(display, screen), h = DisplayHeight(display, screen);
    if (DefaultDepth(display, screen) != 24 || visual->class != TrueColor) return 2;
    if (argc == 2) {
        // One large read, outside the measured window. Find the black/white
        // pair and its distinct cyan anchor, keeping clear of the cell edges.
        XImage *img = XGetImage(display, root, 0, 0, w, h, AllPlanes, ZPixmap);
        if (!img) return 2;
        for (int y = 8; y < h - 8; y += 4) {
            for (int x = 8; x < w - STRIP - 8; x += 4) {
                if (state_at(img, x - 6, y - 6, visual) == 0
                    && state_at(img, x + 6, y + 6, visual) == 0) {
                    printf("%d %d\n", x, y);
                    XDestroyImage(img);
                    XCloseDisplay(display);
                    return 0;
                }
            }
        }
        XDestroyImage(img);
        XCloseDisplay(display);
        return 3;
    }
    char *end_x, *end_y;
    long x = strtol(argv[2], &end_x, 10), y = strtol(argv[3], &end_y, 10);
    if (*end_x || *end_y || x < 0 || y < 0 || x >= w - STRIP || y >= h) return 2;
    struct sigaction action = {0};
    action.sa_handler = stop;
    sigemptyset(&action.sa_mask);
    if (sigaction(SIGTERM, &action, NULL)) return 2;
    int64_t start = ns(CLOCK_MONOTONIC), cpu = ns(CLOCK_PROCESS_CPUTIME_ID);
    size_t i = 0;
    int64_t next = start;
    for (; i < LIMIT && !stopped && next - start < INT64_C(5000000000); next += 1000000) {
        struct timespec deadline = {next / 1000000000, next % 1000000000};
        int error = clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &deadline, NULL);
        if (error == EINTR && stopped) break;
        if (error) return 2;
        int64_t begin = ns(CLOCK_MONOTONIC);
        XImage *img = XGetImage(display, root, x, y, STRIP, 1, AllPlanes, ZPixmap);
        int64_t end = ns(CLOCK_MONOTONIC);
        if (!img) return 2;
        int state = state_at(img, 0, 0, visual);
        XDestroyImage(img);
        samples[i++] = (struct sample){begin, end, state};
        if (i == 1) {
            fprintf(stderr, "ready %d\n", state);
            fflush(stderr);
        }
        // Never catch up with back-to-back reads after a deschedule.
        if (next < end - 1000000) next = end;
    }
    cpu = ns(CLOCK_PROCESS_CPUTIME_ID) - cpu;
    printf("cpu_ns,%" PRId64 "\n", cpu);
    puts("begin_ns,end_ns,state");
    for (size_t j = 0; j < i; ++j)
        printf("%" PRId64 ",%" PRId64 ",%d\n", samples[j].begin, samples[j].end, samples[j].state);
    XCloseDisplay(display);
    return i ? 0 : 2;
}
