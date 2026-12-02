// macOS process lifetime high-water mark from the kernel, in bytes.
#include <errno.h>
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>

int main(int argc, char **argv) {
    for (int i = 1; i < argc; ++i) {
        char *end;
        long pid = strtol(argv[i], &end, 10);
        if (*end || pid <= 0 || pid > 2147483647L) return 2;
        struct rusage_info_v4 stats;
        if (proc_pid_rusage((int)pid, RUSAGE_INFO_V4, (rusage_info_t *)&stats)) {
            perror("proc_pid_rusage");
            return 1;
        }
        printf("{\"pid\":%ld,\"resident_bytes\":%llu,\"physical_bytes\":%llu,\"lifetime_peak_physical_bytes\":%llu}\n",
               pid, stats.ri_resident_size, stats.ri_phys_footprint, stats.ri_lifetime_max_phys_footprint);
    }
    return 0;
}
