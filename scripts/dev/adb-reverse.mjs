// Forward device localhost:8081 (Metro), :3000 (API) and :54321 (local Supabase) to this PC, for emulator or USB phone.
// Skips quietly when adb or a device isn't available (e.g. Wi-Fi phone: use your LAN IP instead).
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const adb = sdk ? join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb') : 'adb';
const ports = [8081, Number(process.env.API_PORT ?? 3000), 54321];

try {
  const devices = execFileSync(adb, ['devices'], { encoding: 'utf8', timeout: 15_000 })
    .split('\n').slice(1).filter((l) => l.trim().endsWith('\tdevice')).map((l) => l.split('\t')[0]);
  for (const serial of devices) {
    // Tunnels from a previous (restarted) adb server stay listed but dead: always recreate.
    execFileSync(adb, ['-s', serial, 'reverse', '--remove-all'], { timeout: 15_000 });
    for (const p of ports) execFileSync(adb, ['-s', serial, 'reverse', `tcp:${p}`, `tcp:${p}`], { timeout: 15_000 });
    console.log(`adb reverse ${ports.join(', ')} -> ${serial}`);
  }
  if (!devices.length) console.log('adb: no device connected; skipping reverse.');
} catch (e) {
  // A wedged adb server hangs forever; never block dev on it.
  if (e.code === 'ETIMEDOUT') console.log('adb not responding; skipped reverse. Fix: adb kill-server, then rerun.');
  else console.log('adb not found; skipping reverse.');
}
