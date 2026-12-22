import { spawn } from "node:child_process";

export type DockerLogin = (
  host: string,
  username: string,
  password: string,
) => Promise<void>;

export const dockerLogin: DockerLogin = (host, username, password) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["login", host, "--username", username, "--password-stdin"],
      {
        stdio: ["pipe", "inherit", "pipe"],
      },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) =>
      reject(new Error(`Could not run docker: ${error.message}`)),
    );
    child.on("close", (code) => {
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `docker login to ${host} failed (exit code ${code}): ${stderr.trim()}`,
          ),
        );
    });
    child.stdin.end(password);
  });
