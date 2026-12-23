const { test } = require('node:test');
const assert = require('node:assert/strict');
const { grantArgs } = require('./serial-access.cjs');

test('limits grants to a numeric user and a single Linux USB serial port', () => {
  assert.deepEqual(grantArgs('/dev/ttyACM0', 1000), [
    '/usr/bin/setfacl',
    '-m',
    'u:1000:rw',
    '--',
    '/dev/ttyACM0',
  ]);
  for (const name of ['/dev/ttyS4', '/dev/ttyUSB0/../sda', '/etc/passwd', '/dev/ttyACM0;id', null])
    assert.throws(() => grantArgs(name, 1000));
  assert.throws(() => grantArgs('/dev/ttyUSB0', 0));
});

test('requires a matching denied port and approval before invoking the OS', async (t) => {
  const fs = require('node:fs/promises');
  t.mock.method(process, 'getuid', () => 1000);
  t.mock.method(fs, 'lstat', async () => ({ isCharacterDevice: () => true, ino: 1, rdev: 2 }));
  let granted = false;
  t.mock.method(fs, 'access', async () => {
    if (!granted) throw Error('EACCES');
  });
  const cp = require('node:child_process');
  const original = cp.execFile;
  t.after(() => {
    cp.execFile = original;
  });
  const command = (cp.execFile = t.mock.fn((exe, args, opts, done) => {
    assert.equal(exe, '/usr/bin/pkexec');
    assert.deepEqual(args, grantArgs('/dev/ttyACM0', 1000));
    granted = true;
    done(null, '');
  }));
  delete require.cache[require.resolve('./serial-access.cjs')];
  const { requestAccess } = require('./serial-access.cjs');
  const path = '/dev/ttyACM0';
  const ports = [{ path, accessDenied: true, state: 'retry' }];
  await assert.rejects(requestAccess(path, [], async () => true));
  await requestAccess(path, ports, async () => false);
  assert.equal(command.mock.callCount(), 0);
  await requestAccess(path, ports, async () => true);
  assert.equal(command.mock.callCount(), 1);
});

for (const group of ['dialout', 'uucp', 'root']) {
  test('Linux USB setup for ' + group, async (t) => {
    const fs = require('node:fs/promises');
    t.mock.method(process, 'getuid', () => 1000);
    t.mock.method(process, 'getgroups', () => [1000]);
    t.mock.method(fs, 'lstat', async () => ({
      isCharacterDevice: () => true,
      ino: 15,
      rdev: 9,
      gid: 20,
      mode: 0o660,
    }));
    t.mock.method(fs, 'access', async (path) => {
      if (path.startsWith('/dev/')) throw Error('EACCES');
    });
    delete require.cache[require.resolve('./serial-access.cjs')];
    const { requestAccess } = require('./serial-access.cjs');
    const path = '/dev/ttyACM0';
    const ports = [{ path, accessDenied: true, state: 'retry' }];
    let calls = 0;
    const execute = async (file, args) => {
      if (file === '/usr/bin/getent') return { stdout: group + ':x:20:\n' };
      if (file === '/usr/bin/id') return { stdout: calls ? '1000 20' : '1000' };
      assert.equal(file, '/usr/bin/pkexec');
      assert.deepEqual(args, [
        '/usr/sbin/usermod',
        '-a',
        '-G',
        group,
        '--',
        require('node:os').userInfo().username,
      ]);
      calls++;
    };
    if (group === 'root') {
      await assert.rejects(
        requestAccess(path, ports, async () => 'permanent', execute),
        /eligible/,
      );
      assert.equal(calls, 0);
      return;
    }
    await requestAccess(path, ports, async () => null, execute);
    assert.equal(calls, 0);
    assert.match(
      await requestAccess(
        path,
        ports,
        async (_, name) => {
          assert.equal(name, group);
          return 'permanent';
        },
        execute,
      ),
      /setup saved/,
    );
    assert.match(await requestAccess(path, ports, () => assert.fail('repeated prompt'), execute), /Sign out/);
    assert.equal(calls, 1);
  });
}
