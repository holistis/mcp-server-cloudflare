---
'containers-mcp': patch
---

Reject `..` segments in `toWorkdirPath()` that would resolve outside the sandbox's working directory. `container_file_read`, `container_file_write`, and `container_file_delete` all resolve their client-supplied path through this function before running `cat`, `rm -r`, or a write against it; a path like `../etc/passwd` previously passed through unchanged and resolved outside `/workdir`. An absolute-looking path such as `/etc/passwd` is still treated as relative to the working directory, as it was before this fix, since that was already the documented, intentional behavior, not the gap being closed.
