import { chromium } from 'playwright';

async function main() {
    console.log('🚀 Запуск тестового скрипта...');
    
    try {
        const browser = await chromium.launch({
            headless: false // Показываем браузер
        });
        
        const page = await browser.newPage();
        console.log('📱 Переходим на сайт...');
        
        await page.goto('https://example.com');
        console.log('✅ Заголовок страницы:', await page.title());
        
        await browser.close();
        console.log('✨ Тест завершен успешно!');
        
    } catch (error) {
        console.error('❌ Ошибка:', error);
    }
}

main();