// Forward device localhost:8081 (Metro) and :3000 (API) to this PC, for emulator or USB phone.
// Skips quietly when adb or a device isn't available (e.g. Wi-Fi phone: use your LAN IP instead).
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const adb = sdk ? join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb') : 'adb';
const ports = [8081, Number(process.env.API_PORT ?? 3000)];

try {
  const devices = execFileSync(adb, ['devices'], { encoding: 'utf8' })
    .split('\n').slice(1).filter((l) => l.trim().endsWith('\tdevice')).map((l) => l.split('\t')[0]);
  for (const serial of devices) {
    for (const p of ports) execFileSync(adb, ['-s', serial, 'reverse', `tcp:${p}`, `tcp:${p}`]);
    console.log(`adb reverse ${ports.join(', ')} -> ${serial}`);
  }
  if (!devices.length) console.log('adb: no device connected; skipping reverse.');
} catch {
  console.log('adb not found; skipping reverse.');
}
