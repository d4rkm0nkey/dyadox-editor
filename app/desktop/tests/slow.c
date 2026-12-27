// A slow disk for the tests: LD_PRELOAD makes flushing a file take DYADOX_SLOW_MS, if its path
// contains DYADOX_SLOW_IN.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

int fsync(int fd) {
  char link[64], path[4096];
  struct stat s;
  const char *ms = getenv("DYADOX_SLOW_MS"), *in = getenv("DYADOX_SLOW_IN");
  snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
  ssize_t n = readlink(link, path, sizeof path - 1);
  if (n > 0 && ms && in) {
    path[n] = 0;
    if (strstr(path, in) && !fstat(fd, &s) && S_ISREG(s.st_mode)) usleep(atoi(ms) * 1000);
  }
  int (*real)(int) = dlsym(RTLD_NEXT, "fsync");
  return real(fd);
}
