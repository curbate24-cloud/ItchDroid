import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";

const androidDir = path.resolve("android");
const isWin = process.platform === "win32";
const gradlew = path.join(androidDir, isWin ? "gradlew.bat" : "gradlew");

if (!fs.existsSync(gradlew)) {
  console.error(`ERROR: Gradle wrapper not found at ${gradlew}`);
  process.exit(1);
}

const javaCheck = spawnSync("java", ["-version"], { stdio: "ignore" });
if (javaCheck.error || javaCheck.status !== 0) {
  console.error(
    "ERROR: Java (JDK 21) is not installed or not on PATH. Install JDK 21 and Android SDK (API 36) to build the debug APK locally, or run the GitHub Actions workflow (.github/workflows/android-debug.yml)."
  );
  process.exit(1);
}

if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
  const localProps = path.join(androidDir, "local.properties");
  if (!fs.existsSync(localProps)) {
    console.error(
      "ERROR: Android SDK not configured (set ANDROID_HOME or ANDROID_SDK_ROOT, or create android/local.properties with sdk.dir=...)."
    );
    process.exit(1);
  }
}

const result = spawnSync(gradlew, ["assembleDebug", "--no-daemon"], {
  cwd: androidDir,
  stdio: "inherit",
  shell: isWin,
});

process.exit(result.status ?? 1);
