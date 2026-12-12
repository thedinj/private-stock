import { execFile } from "node:child_process";
import { promisify } from "node:util";

/**
 * When the helper may work, on this machine (§5d "A second reading on the desktop").
 *
 * The machine is somebody's desktop, which is the whole reason the helper is allowed to exist at
 * all: it works while nobody is at it, after whatever else runs overnight, and stops in time for
 * the morning. Windows answers each question here; the helper only asks.
 */

const run = promisify(execFile);

const powershell = async (script: string): Promise<string> => {
    const { stdout } = await run(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        { windowsHide: true, timeout: 60_000 }
    );

    return stdout.trim();
};

/**
 * The next time the clock reads `until` (HH:MM, local), after `now`.
 *
 * "Next", so a start at 02:05 stops at 05:00 the same morning and a start at 06:00 runs through to
 * 05:00 tomorrow rather than not at all.
 */
export const deadlineAfter = (now: Date, until: string): Date => {
    const [hours, minutes] = until.split(":").map(Number);
    const deadline = new Date(now);

    deadline.setHours(hours, minutes, 0, 0);

    if (deadline <= now) {
        deadline.setDate(deadline.getDate() + 1);
    }

    return deadline;
};

export const sleepFor = (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms));

/** Whether a scheduled task is running now. A task that does not exist is not running. */
const taskRunning = async (name: string): Promise<boolean> => {
    const quoted = name.replace(/'/g, "''");

    try {
        return (
            (await powershell(
                `(Get-ScheduledTask -TaskName '${quoted}' -ErrorAction Stop).State`
            )) === "Running"
        );
    } catch {
        return false;
    }
};

/**
 * Wait while `name` runs, up to the deadline. True when it has finished (or was never running),
 * false when the deadline came first.
 */
export const waitForTask = async (
    name: string,
    deadline: Date,
    log: (line: string) => void
): Promise<boolean> => {
    let said = false;

    while (await taskRunning(name)) {
        if (!said) {
            log(`waiting for "${name}" to finish`);
            said = true;
        }

        if (Date.now() + 60_000 >= deadline.getTime()) {
            return false;
        }

        await sleepFor(60_000);
    }

    return true;
};

/** Milliseconds since the last keyboard or mouse input on this machine's session. */
const idleMs = async (): Promise<number> => {
    const script = `
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Idle {
  [StructLayout(LayoutKind.Sequential)] struct Info { public uint Size; public uint Time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Info info);
  public static uint Ms() { var i = new Info(); i.Size = (uint)Marshal.SizeOf(i); GetLastInputInfo(ref i); return (uint)Environment.TickCount - i.Time; }
}
'@
[Idle]::Ms()`;

    return Number(await powershell(script));
};

/** Somebody touched the machine this recently, so it is theirs and is not put to sleep. */
const IN_USE_MS = 15 * 60_000;

/**
 * Put the machine to sleep -- not hibernate, not shut down -- unless somebody is using it.
 * Returns what it did, for the log.
 */
export const sleepIfIdle = async (): Promise<string> => {
    const idle = await idleMs().catch(() => 0);

    if (idle < IN_USE_MS) {
        return `not sleeping: last used ${Math.round(idle / 60_000)} min ago`;
    }

    await powershell(
        "Add-Type -AssemblyName System.Windows.Forms; " +
            "[void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"
    );

    return "slept";
};
