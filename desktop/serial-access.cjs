const { lstat, access } = require('node:fs/promises');
const { constants } = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

function grantArgs(path, uid) {
  if (
    typeof path !== 'string' ||
    !/^\/dev\/tty(?:ACM|USB)\d+$/.test(path) ||
    !Number.isSafeInteger(uid) ||
    uid <= 0
  )
    throw Error('Invalid USB serial port or user.');
  return ['/usr/bin/setfacl', '-m', 'u:' + uid + ':rw', '--', path];
}

const run = promisify(execFile);
const { userInfo } = require('node:os');
const login = 'Sign out of Linux completely, sign back in and open Aerovhyn GCS.';

async function serialGroup(device, user, execute) {
  if (!Number.isSafeInteger(device.gid) || (device.mode & 0o060) !== 0o060) return null;
  const query = async (file, args) => (await execute(file, args, { timeout: 5000 })).stdout.trim();
  const [name, , gid] = (await query('/usr/bin/getent', ['group', String(device.gid)])).split(':');
  if (!['dialout', 'uucp'].includes(name) || Number(gid) !== device.gid) return null;
  const groups = await query('/usr/bin/id', ['-G', '--', user]);
  return { name, member: groups.split(/\s+/).includes(gid) };
}

async function requestAccess(path, ports, confirm, execute = run) {
  const args = grantArgs(path, process.getuid());
  if (!ports.some((p) => p.path === path && p.accessDenied && p.state === 'retry'))
    throw Error('Refresh the connection list before retrying.');
  const device = await lstat(path);
  if (!device.isCharacterDevice()) throw Error('USB serial device unavailable.');
  if (
    await access(path, constants.R_OK | constants.W_OK).then(
      () => true,
      () => false,
    )
  )
    return 'Linux already permits access. Close other serial applications and retry.';
  const user = userInfo().username;
  const group = await serialGroup(device, user, execute).catch(() => null);
  if (group?.member && !process.getgroups().includes(device.gid)) return login;
  const choice = await confirm(path, group && !group.member ? group.name : null, user);
  if (!choice) return 'Access request cancelled.';
  const current = await lstat(path);
  if (
    !current.isCharacterDevice() ||
    current.ino !== device.ino ||
    current.rdev !== device.rdev ||
    current.gid !== device.gid
  )
    throw Error('Device changed. Check the port and retry.');
  if (choice === 'permanent') {
    if (!group || group.member) throw Error('No eligible serial group.');
    const tool = await access('/usr/sbin/usermod', constants.X_OK).then(
      () => '/usr/sbin/usermod',
      () => '/usr/bin/usermod',
    );
    try {
      await execute('/usr/bin/pkexec', [tool, '-a', '-G', group.name, '--', user], { timeout: 90000 });
    } catch {
      throw Error('Setup cancelled or blocked. Linux needs administrator approval, pkexec and usermod.');
    }
    const updated = await serialGroup(current, user, execute);
    if (!updated?.member)
      throw Error('Linux did not confirm serial group membership. Ask the PC administrator.');
    return 'USB setup saved for ' + user + '. ' + login;
  }
  if (choice !== 'temporary' && choice !== true) throw Error('Invalid permission choice.');
  try {
    await execute('/usr/bin/pkexec', args, { timeout: 90000 });
    await access(path, constants.R_OK | constants.W_OK);
  } catch {
    throw Error(
      'Access was not granted. Check administrator approval and availability of pkexec and setfacl.',
    );
  }
  return 'Access granted. Automatic scanning will retry within 10 seconds.';
}
module.exports = { grantArgs, requestAccess };
