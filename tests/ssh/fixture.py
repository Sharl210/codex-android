"""Ephemeral, loopback-only SSH and SFTP fixtures. No real login or system shell."""
import asyncio
import json
import os
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import asyncssh


async def session(proc):
    if proc.command == "true":
        proc.exit(0)
    elif proc.command == "test-output":
        proc.stdout.write("ordinary")
        proc.stderr.write("diagnostic")
        proc.exit(17)
    elif proc.command is None:
        async for line in proc.stdin:
            proc.stdout.write(line)
        proc.exit(0)
    else:
        proc.exit(127)


async def test(key_auth):
    client = asyncssh.generate_private_key("ssh-ed25519")
    host = asyncssh.generate_private_key("ssh-ed25519")
    secret = secrets.token_hex(16)
    attempts = []

    class Server(asyncssh.SSHServer):
        def connection_made(self, conn):
            attempts.append([])
            self.attempt = attempts[-1]

        def password_auth_supported(self):
            return not key_auth

        def public_key_auth_supported(self):
            return key_auth

        def validate_password(self, username, password):
            self.attempt.append("password")
            return username == "fixture" and secret == password

        def validate_public_key(self, username, key):
            self.attempt.append("publickey")
            return username == "fixture" and client.convert_to_public() == key

    with TemporaryDirectory() as root:
        label = secrets.token_hex(8)
        Path(root, "same.txt").write_text(label)
        async with asyncssh.listen("127.0.0.1", 0, server_factory=Server, process_factory=session,
                                   server_host_keys=[host], sftp_factory=lambda c: asyncssh.SFTPServer(c, chroot=root)) as srv:
            profile = dict(user="fixture", address="127.0.0.1", port=srv.get_port(),
                           expected=host.get_algorithm()+" "+host.get_fingerprint("sha256"),
                           key=key_auth, fixture=label, secret=client.export_private_key().decode() if key_auth else secret)
            proc = await asyncio.create_subprocess_exec("java", "-cp", os.environ["CE_TEST_CP"], "com.ce.ssh.ConnectionTest",
                                                        stdin=asyncio.subprocess.PIPE)
            await asyncio.wait_for(proc.communicate((json.dumps(profile)+"\n").encode()), 50)
            assert proc.returncode == 0
            print("Authentication checks per connection", [len(x) for x in attempts])
            assert len(attempts) == 3 and all(attempts[:2]) and not attempts[2], "changed fingerprint must fail before login"


async def main():
    await asyncio.gather(test(False), test(True))


asyncio.run(main())
