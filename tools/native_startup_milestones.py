"""Align GTK map and renderer observation clocks for a pinned, owned cold restore."""
import re
import shlex
import subprocess
from pathlib import Path


def install_window_probe(root, env):
    module = root / "startup-window-probe.so"
    flags = subprocess.check_output(["pkg-config", "--cflags", "--libs", "gtk+-3.0"], text=True)
    subprocess.run(["cc", "-shared", "-fPIC", "-Wall", "-Wextra", "-Werror",
                    str(Path(__file__).with_name("native_startup_window_probe.c")), "-o", str(module),
                    *shlex.split(flags)], check=True)
    env["GTK_MODULES"] = ":".join(filter(None, [env.get("GTK_MODULES"), str(module)]))


def milestones(phases, driver_log):
    pid = phases["restoredPid"]
    matches = re.findall(rf"^GK_STARTUP_MAP {pid} (\d+) (\d+) (\w+)$", driver_log.read_text(), re.M)
    if len(matches) != 1:
        raise ValueError(f"Expected one mapped GTK application window for restored PID {pid}")
    mono, epoch, backend = matches[0]
    mapped = int(mono) / 1000 - phases["launchStartedMonotonic"] * 1000
    observation = phases["rendererGraphObservation"]
    # GTK sampled realtime and monotonic together. DOMHighResTimeStamp values
    # are relative to navigation, not process launch.
    navigation = mapped + (observation["timeOrigin"] - int(epoch) / 1000)
    if mapped < 0:
        raise ValueError("GTK map timestamp precedes process launch request")
    result = {"appPid": pid, "backend": backend, "windowMappedMs": mapped}
    for key, phase in [("graph", "firstGraphFrameMs"), ("firstFileRow", "firstFileFrameMs")]:
        stamp = observation.get(key + "AnimationFrameMs")
        if observation.get(key + "PresentAtInstall") or stamp is None:
            raise ValueError(f"First {key} frame was not observed for restored PID {pid}")
        result[phase] = navigation + stamp
    result["renderer"] = observation
    return result
