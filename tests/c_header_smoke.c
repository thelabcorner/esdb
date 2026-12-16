#include <esdb/esdb.h>
#include <string.h>
#include <stdio.h>

int main(void) {
    esdb_open_options options;
    esdb_error error;
    esdb_open_options_init(&options);
    esdb_error_clear(&error);
    if (options.struct_size != sizeof(options)) return 1;
    if (esdb_abi_version() != ESDB_ABI_VERSION) return 2;
    if (strcmp(esdb_status_name(ESDB_OK), "ok") != 0) return 3;
    char version[64];
    if (snprintf(version, sizeof(version), "%u.%u.%u", ESDB_VERSION_MAJOR, ESDB_VERSION_MINOR, ESDB_VERSION_PATCH) < 0) return 4;
    if (strcmp(version, ESDB_VERSION_STRING) != 0 || strcmp(version, esdb_version()) != 0) return 5;
    return 0;
}
