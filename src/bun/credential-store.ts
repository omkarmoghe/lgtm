import { spawn } from "node:child_process";
import { readFile, unlink, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CredentialBackend } from "../shared/models";

export type CredentialStore = {
  readonly backend: CredentialBackend;
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
};

type ProcessResult = {
  code: number;
  stdout: string;
  stderr: string;
};

function runProcess(
  command: string,
  args: string[],
  input = "",
  environment: Record<string, string> = {},
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...environment },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? -1, stdout, stderr });
    });
    child.stdin.write(input);
    child.stdin.end();
  });
}

function processFailure(command: string, stderr: string): Error {
  const lines = stderr.trim().split(/\r?\n/);
  const detail = lines[lines.length - 1];
  return new Error(detail ? `${command}: ${detail}` : `${command} failed`);
}

class MacOSKeychainCredentialStore implements CredentialStore {
  readonly backend = "macos-keychain" as const;
  private readonly service = "com.example.prdashboard.github";
  private readonly account = "github.com";

  async get(): Promise<string | null> {
    const result = await runProcess("security", [
      "find-generic-password",
      "-a",
      this.account,
      "-s",
      this.service,
      "-w",
    ]);
    if (result.code !== 0) return null;
    return result.stdout.replace(/\r?\n$/, "");
  }

  async set(token: string): Promise<void> {
    const result = await runProcess(
      "security",
      ["add-generic-password", "-a", this.account, "-s", this.service, "-U", "-w"],
      `${token}\n${token}\n`,
    );
    if (result.code !== 0) throw processFailure("security", result.stderr);
  }

  async clear(): Promise<void> {
    await runProcess("security", [
      "delete-generic-password",
      "-a",
      this.account,
      "-s",
      this.service,
    ]);
  }
}

class LinuxSecretServiceCredentialStore implements CredentialStore {
  readonly backend = "linux-secret-service" as const;
  private readonly attributes = ["service", "lgtm", "host", "github.com"];

  async get(): Promise<string | null> {
    try {
      const result = await runProcess("secret-tool", ["lookup", ...this.attributes]);
      if (result.code !== 0) return null;
      return result.stdout.replace(/\r?\n$/, "");
    } catch (error) {
      throw new Error(
        `secret-tool is unavailable; install a Secret Service keyring implementation (${(error as Error).message})`,
      );
    }
  }

  async set(token: string): Promise<void> {
    try {
      const result = await runProcess(
        "secret-tool",
        ["store", "--label=PR Dashboard GitHub token", ...this.attributes],
        `${token}\n`,
      );
      if (result.code !== 0) throw processFailure("secret-tool", result.stderr);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error("secret-tool is unavailable; install a Secret Service keyring implementation");
      }
      throw error;
    }
  }

  async clear(): Promise<void> {
    try {
      await runProcess("secret-tool", ["clear", ...this.attributes]);
    } catch {
      // Clearing is best-effort when the platform keyring is unavailable.
    }
  }
}

class WindowsDpapiCredentialStore implements CredentialStore {
  readonly backend = "windows-dpapi" as const;
  private readonly filePath: string;

  constructor(userDataDirectory: string) {
    this.filePath = join(userDataDirectory, "github-token.dpapi");
  }

  async get(): Promise<string | null> {
    let protectedValue: string;
    try {
      protectedValue = (await readFile(this.filePath, "utf8")).trim();
    } catch {
      return null;
    }
    const script = [
      "Add-Type -AssemblyName System.Security;",
      "$protectedBytes = [Convert]::FromBase64String($env:LGTM_PROTECTED_SECRET);",
      "$bytes = [System.Security.Cryptography.ProtectedData]::Unprotect($protectedBytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);",
      "[Console]::Write([System.Text.Encoding]::UTF8.GetString($bytes))",
    ].join(" ");
    const result = await runProcess(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      "",
      { LGTM_PROTECTED_SECRET: protectedValue },
    );
    if (result.code !== 0) throw processFailure("powershell", result.stderr);
    return result.stdout;
  }

  async set(token: string): Promise<void> {
    const script = [
      "Add-Type -AssemblyName System.Security;",
      "$bytes = [System.Text.Encoding]::UTF8.GetBytes($env:LGTM_SECRET_INPUT);",
      "$protectedBytes = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);",
      "[Console]::Write([Convert]::ToBase64String($protectedBytes))",
    ].join(" ");
    const result = await runProcess(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      "",
      { LGTM_SECRET_INPUT: token },
    );
    if (result.code !== 0) throw processFailure("powershell", result.stderr);
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, result.stdout.trim(), { mode: 0o600 });
  }

  async clear(): Promise<void> {
    try {
      await unlink(this.filePath);
    } catch {
      // Already absent.
    }
  }
}

class UnsupportedCredentialStore implements CredentialStore {
  readonly backend = "unsupported" as const;

  async get(): Promise<string | null> {
    return null;
  }

  async set(): Promise<void> {
    throw new Error(`Secure token storage is not implemented for ${process.platform}`);
  }

  async clear(): Promise<void> {}
}

export function createCredentialStore(userDataDirectory: string): CredentialStore {
  if (process.platform === "darwin") return new MacOSKeychainCredentialStore();
  if (process.platform === "linux") return new LinuxSecretServiceCredentialStore();
  if (process.platform === "win32") return new WindowsDpapiCredentialStore(userDataDirectory);
  return new UnsupportedCredentialStore();
}
