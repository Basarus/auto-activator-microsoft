import fs from "fs";
import path from "path";
import Bottleneck from "bottleneck";
import { loadConfig, loadProxies, loadAccounts } from "./config/loader";
import { createLogger } from "./utils/logger";
import { MicrosoftRedeemer } from "./services/redeemer";
import { VanyaVPNManager } from "./services/vanyaVPNManager";
import { MicrosoftAccount, AccountResult } from "./types";

/**
 * Задержка
 */
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Сохранение результатов
 */
function saveResults(results: AccountResult[], outputPath: string): void {
  const successResults = results.filter((r) => r.success);
  const failedResults = results.filter((r) => !r.success);

  const report = {
    timestamp: new Date().toISOString(),
    total: results.length,
    success: successResults.length,
    failed: failedResults.length,
    successRate: `${((successResults.length / results.length) * 100).toFixed(2)}%`,
    results: results.map((r) => ({
      ...r,
      timestamp: r.timestamp.toISOString(),
    })),
  };

  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));

  // Сохраняем CSV
  const csvPath = outputPath.replace(".json", ".csv");
  const csvContent = [
    [
      "email",
      "key",
      "success",
      "timestamp",
      "error",
      "product_name",
      "activation_time_ms",
      "region",
    ].join(","),
    ...results.map((r) =>
      [
        r.email,
        r.key,
        r.success ? "YES" : "NO",
        r.timestamp.toISOString(),
        r.error || "",
        r.details?.productName || "",
        r.details?.activationTime || "",
        r.details?.region || "",
      ].join(","),
    ),
  ].join("\n");

  fs.writeFileSync(csvPath, csvContent);

  console.log(`\n📊 Results saved to:`);
  console.log(`   JSON: ${outputPath}`);
  console.log(`   CSV:  ${csvPath}`);
}

/**
 * Основная функция
 */
async function main() {
  console.log(`
╔════════════════════════════════════════════════════════════╗
║     Microsoft Account Redeem Automation v1.0              ║
║                   with Vanya VPN Support                   ║
╚════════════════════════════════════════════════════════════╝
  `);

  // Загрузка конфигурации
  const config = loadConfig();
  const logger = createLogger(config);

  logger.info("Configuration loaded", config);

  // Создание директории для логов
  const logDir = path.dirname(config.logFile);
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  // Загрузка аккаунтов
  const accountsFile = process.argv[2] || "./accounts.csv";

  if (!fs.existsSync(accountsFile)) {
    logger.error(`Accounts file not found: ${accountsFile}`);
    console.log("\n❌ Please create accounts.csv with columns:");
    console.log("   email,password,key,totp_secret,proxy,region");
    console.log("\n📝 Example:");
    console.log(
      "   user@outlook.com,Pass123!,XXXXX-XXXXX-XXXXX-XXXXX-XXXXX,JBSWY3DPEHPK3PXP,,",
    );
    process.exit(1);
  }

  const accountsData = await loadAccounts(accountsFile);

  // Преобразуем данные в нужный формат
  const accounts: MicrosoftAccount[] = accountsData.map((row: any) => ({
    email: row.email,
    password: row.password,
    key: row.key,
    totpSecret: row.totp_secret || row.totpSecret,
    proxy: row.proxy,
    region: row.region,
    vanyaVpnKey: row.vanya_key || row.vanyaVpnKey,
  }));

  logger.info(`✅ Loaded ${accounts.length} accounts from ${accountsFile}`);

  // Загрузка прокси
  let proxies: string[] = [];
  if (config.proxyEnabled) {
    proxies = loadProxies(config.proxyListPath);
    logger.info(`✅ Loaded ${proxies.length} proxies`);

    if (proxies.length === 0) {
      logger.warn("⚠️ Proxy enabled but no proxies loaded");
    }
  }

  // Инициализация VPN менеджера
  let vpnManager: VanyaVPNManager | null = null;
  if (config.vpnEnabled) {
    vpnManager = new VanyaVPNManager(
      logger,
      config.vanyaVpnKey,
      config.vanyaVpnPath,
      config.vanyaUseApi,
    );
    logger.info("✅ Vanya VPN Manager initialized");
  }

  // Создание ограничителя с bottleneck
  const limiter = new Bottleneck({
    maxConcurrent: config.maxConcurrent,
    minTime: 2000, // минимум 2 секунды между задачами
    reservoir: config.maxConcurrent * 5, // максимум задач в очереди
    reservoirRefreshInterval: 60000, // обновление каждую минуту
    reservoirRefreshAmount: config.maxConcurrent * 5,
  });

  // Обработка аккаунтов
  const results: AccountResult[] = [];
  let processed = 0;

  console.log(`\n🚀 Starting processing of ${accounts.length} accounts...`);
  console.log(`   Max concurrent: ${config.maxConcurrent}`);
  console.log(
    `   Headless mode: ${config.headless ? "YES" : "NO (browser will show)"}`,
  );
  console.log(`   VPN enabled: ${config.vpnEnabled ? "YES" : "NO"}`);
  console.log(`   VPN type: ${config.vpnType}\n`);

  // Создаем массив промисов
  const accountPromises = accounts.map((account, index) => {
    return limiter.schedule(async () => {
      // Rate limiting - задержка между стартами
      await delay(index * 1000);

      // Создаем VPN менеджер для конкретного аккаунта (если есть свой ключ)
      let accountVpnManager = vpnManager;

      // Если у аккаунта свой ключ для VPN, создаем отдельный менеджер
      if (config.vpnEnabled && account.vanyaVpnKey) {
        logger.info(`[${account.email}] Using account-specific VPN key`);
        accountVpnManager = new VanyaVPNManager(
          logger,
          account.vanyaVpnKey,
          config.vanyaVpnPath,
          config.vanyaUseApi,
        );
      }

      const redeemer = new MicrosoftRedeemer(
        logger,
        config.headless,
        config.timeout,
      );

      try {
        logger.info(
          `[${account.email}] 🚀 Processing (${processed + 1}/${accounts.length})`,
        );

        await redeemer.initialize();

        // Попытки с ретраями
        let result: AccountResult | null = null;
        for (let attempt = 1; attempt <= config.retryCount; attempt++) {
          try {
            // Передаем VPN менеджер в redeemer для автоматического определения региона
            result = await redeemer.redeem(account, accountVpnManager);

            if (result.success) {
              logger.info(
                `[${account.email}] ✅ Success on attempt ${attempt}`,
              );
              break;
            } else {
              logger.warn(
                `[${account.email}] ❌ Failed on attempt ${attempt}: ${result.error}`,
              );

              if (attempt < config.retryCount) {
                logger.info(
                  `[${account.email}] ⏳ Retrying in ${config.retryDelay / 1000}s...`,
                );
                await delay(config.retryDelay);
              }
            }
          } catch (error) {
            logger.error(
              `[${account.email}] Error on attempt ${attempt}:`,
              error,
            );
            if (attempt === config.retryCount) {
              result = {
                email: account.email,
                key: account.key,
                success: false,
                timestamp: new Date(),
                error: error instanceof Error ? error.message : "Unknown error",
              };
            } else {
              await delay(config.retryDelay);
            }
          }
        }

        if (result) {
          results.push(result);
        }
      } catch (error) {
        logger.error(`[${account.email}] Critical error:`, error);
        results.push({
          email: account.email,
          key: account.key,
          success: false,
          timestamp: new Date(),
          error: error instanceof Error ? error.message : "Critical error",
        });
      } finally {
        await redeemer.close();

        // Отключаем VPN если использовали отдельный менеджер для аккаунта
        if (account.vanyaVpnKey && accountVpnManager) {
          await accountVpnManager.disconnect();
        }

        processed++;

        // Прогресс
        const successCount = results.filter((r) => r.success).length;
        const failCount = results.filter((r) => !r.success).length;
        const percent = ((processed / accounts.length) * 100).toFixed(1);

        console.log(
          `\r📊 Progress: ${processed}/${accounts.length} (${percent}%) | ✅ ${successCount} | ❌ ${failCount}`,
        );
      }
    });
  });

  // Ожидание завершения всех задач
  await Promise.all(accountPromises);

  // Отключаем основной VPN менеджер
  if (vpnManager) {
    await vpnManager.disconnect();
  }

  // Сохранение результатов
  const outputDir = "./results";
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputFile = path.join(outputDir, `redeem_${timestamp}.json`);

  saveResults(results, outputFile);

  // Итоговый отчет
  const finalSuccess = results.filter((r) => r.success).length;
  const finalFail = results.filter((r) => !r.success).length;
  const successRate = ((finalSuccess / results.length) * 100).toFixed(2);

  // Группируем по регионам
  const regions: { [key: string]: number } = {};
  results.forEach((r) => {
    const region = r.details?.region || "unknown";
    regions[region] = (regions[region] || 0) + 1;
  });

  console.log(`\n
╔════════════════════════════════════════════════════════════╗
║                    FINAL REPORT                            ║
╠════════════════════════════════════════════════════════════╣
║  📊 Total Accounts: ${results.length.toString().padEnd(39)} ║
║  ✅ Successful:     ${finalSuccess.toString().padEnd(39)} ║
║  ❌ Failed:         ${finalFail.toString().padEnd(39)} ║
║  📈 Success Rate:   ${successRate}%${" ".repeat(39 - successRate.length - 1)} ║
╚════════════════════════════════════════════════════════════╝
  `);

  // Показываем статистику по регионам
  if (Object.keys(regions).length > 0) {
    console.log("\n📌 Regions:");
    Object.entries(regions).forEach(([region, count]) => {
      console.log(`   • ${region}: ${count} accounts`);
    });
  }

  // Показываем ошибки
  if (finalFail > 0) {
    console.log("\n❌ Failed accounts (first 5):");
    const failed = results.filter((r) => !r.success && r.error).slice(0, 5);

    failed.forEach((r) => {
      console.log(`   • ${r.email}: ${r.error?.substring(0, 100)}`);
    });

    if (finalFail > 5) {
      console.log(`   ... and ${finalFail - 5} more (see full report)`);
    }
  }
}

// Запуск с обработкой ошибок
main().catch((error) => {
  console.error("💥 Fatal error:", error);
  process.exit(1);
});
