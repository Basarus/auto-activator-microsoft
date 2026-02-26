import dotenv from "dotenv";
import fs from "fs";
import { AppConfig } from "../types";
import csv from 'csv-parser';

dotenv.config();

export function loadConfig(): AppConfig {
  return {
    maxConcurrent: parseInt(process.env.MAX_CONCURRENT || "1"),
    headless: process.env.HEADLESS === "false" ? false : true,
    timeout: parseInt(process.env.TIMEOUT || "60000"),
    retryCount: parseInt(process.env.RETRY_COUNT || "3"),
    retryDelay: parseInt(process.env.RETRY_DELAY || "5000"),
    proxyEnabled: process.env.PROXY_ENABLED === "true",
    proxyListPath: process.env.PROXY_LIST_PATH,
    vpnEnabled: process.env.VPN_ENABLED === "true",
    vpnType:
      (process.env.VPN_TYPE as "vanya" | "nordvpn" | "expressvpn" | "custom") ||
      "vanya",
    vanyaVpnKey: process.env.VANYA_VPN_KEY,
    vanyaVpnPath:
      process.env.VANYA_VPN_PATH || "C:\\Program Files\\VanyaVPN\\vanyavpn.exe",
    vanyaUseApi: process.env.VANYA_USE_API === "true",
    logLevel: process.env.LOG_LEVEL || "info",
    logFile: process.env.LOG_FILE || "./logs/redeem.log",
  };
}

// ЭКСПОРТИРУЕМ ФУНКЦИЮ loadAccounts
export function loadAccounts(csvPath: string): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const results: any[] = [];

    // Проверяем существует ли файл
    if (!fs.existsSync(csvPath)) {
      reject(new Error(`CSV file not found: ${csvPath}`));
      return;
    }

    fs.createReadStream(csvPath)
      .pipe(csv())
      .on("data", (data: any) => results.push(data))
      .on("end", () => {
        resolve(results);
      })
      .on("error", (error: Error) => {
        reject(error);
      });
  });
}

export function loadProxies(proxyListPath?: string): string[] {
  if (!proxyListPath || !fs.existsSync(proxyListPath)) {
    return [];
  }

  const content = fs.readFileSync(proxyListPath, "utf-8");
  return content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
