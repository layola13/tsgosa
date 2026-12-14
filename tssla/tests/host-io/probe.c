#define _GNU_SOURCE
#include <fcntl.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
// usage: probe mode shardMB nw file   mode: mmap|pread|mmapstat
static int fd; static uint8_t *data; static uint64_t dlen;
static uint64_t ns, claim; static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER;
static int mode_pread, nw;
static uint64_t scan(const uint8_t *p, uint64_t n) {
  uint64_t c = 0; const uint8_t *e = p + n, *q = p;
  while (q < e) { const uint8_t *h = memchr(q, 'x', e - q); if (!h) break; c++; q = h + 1; }
  q = p;
  while (q < e) { const uint8_t *h = memchr(q, 0, e - q); if (!h) break; c++; q = h + 1; }
  return c;
}
static void *worker(void *arg) {
  (void)arg; uint64_t tot = 0; uint8_t *buf = NULL; uint64_t cap = 0;
  for (;;) {
    pthread_mutex_lock(&mu); uint64_t i = claim++; pthread_mutex_unlock(&mu);
    if (i >= ns) break;
    uint64_t start = dlen * i / ns, end = dlen * (i + 1) / ns;
    if (mode_pread) {
      uint64_t len = end - start;
      if (cap < len) { free(buf); buf = malloc(len); cap = len; }
      uint64_t got = 0;
      while (got < len) { ssize_t r = pread(fd, buf + got, len - got, start + got); if (r <= 0) break; got += r; }
      tot += scan(buf, got);
    } else tot += scan(data + start, end - start);
  }
  free(buf);
  return (void *)(uintptr_t)tot;
}
int main(int argc, char **argv) {
  mode_pread = !strcmp(argv[1], "pread");
  int statik = !strcmp(argv[1], "mmapstat");
  uint64_t shard = (uint64_t)atoll(argv[2]) << 10;
  nw = atoi(argv[3]);
  fd = open(argv[4], O_RDONLY | O_NOATIME);
  struct stat st; fstat(fd, &st); dlen = st.st_size;
  if (!mode_pread) data = mmap(0, dlen, PROT_READ, MAP_PRIVATE, fd, 0);
  ns = statik ? nw : dlen / shard;
  if (ns < (uint64_t)nw) ns = nw;
  if (ns > 4096) ns = 4096;
  pthread_t th[16];
  for (int i = 0; i < nw; i++) pthread_create(&th[i], 0, worker, 0);
  uint64_t tot = 0;
  for (int i = 0; i < nw; i++) { void *r; pthread_join(th[i], &r); tot += (uint64_t)(uintptr_t)r; }
  printf("%llu\n", (unsigned long long)tot);
  return 0;
}
