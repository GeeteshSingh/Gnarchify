Host: Linux-6.18.44-fc-v1252-x86_64-with-glibc2.39 | Python 3.12.3 | CPUs 1 | single thread, in-process

| workload | events | observe wall s | observe events/s | evaluate us/call | all events counted | clamped |
|---|---|---|---|---|---|---|
| poisson 1000 ev/s | 1,000,663 | 3.05 | 328,602 | 2.7 | True | 0 |
| micro-batch period 1s, 500/batch | 998,396 | 3.10 | 322,129 | 6.9 | True | 0 |

Peak RSS (whole process, incl. generated arrays): 64 MiB
