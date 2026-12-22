import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const spawn = vi.fn();
vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawn(...args),
}));

const { dockerLogin } = await import("../src/docker.js");

function fakeChild(exitCode: number, stderr = "") {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stderr: new PassThrough(),
  });
  let written = "";
  child.stdin.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  child.stdin.on("finish", () => {
    if (stderr) child.stderr.write(stderr);
    setImmediate(() => child.emit("close", exitCode));
  });
  return { child, written: () => written };
}

describe("dockerLogin", () => {
  beforeEach(() => spawn.mockReset());

  it("passes the password on stdin, never as an argument", async () => {
    const fake = fakeChild(0);
    spawn.mockReturnValue(fake.child);
    await dockerLogin("registry.example", "robot$x", "s3cr3t");
    const [cmd, args] = spawn.mock.calls[0];
    expect(cmd).toBe("docker");
    expect(args).toEqual([
      "login",
      "registry.example",
      "--username",
      "robot$x",
      "--password-stdin",
    ]);
    expect(args.join(" ")).not.toContain("s3cr3t");
    expect(fake.written()).toBe("s3cr3t");
  });

  it("rejects with stderr when docker fails", async () => {
    spawn.mockReturnValue(fakeChild(1, "unauthorized").child);
    await expect(dockerLogin("registry.example", "u", "p")).rejects.toThrow(
      /exit code 1\): unauthorized/,
    );
  });
});
