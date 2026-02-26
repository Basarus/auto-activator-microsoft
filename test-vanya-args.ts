// src/test-outline-api.ts
import fetch from "node-fetch";

async function testOutlineAPI() {
  console.log('🔍 Searching for Outline VPN API...');
  
  // Outline обычно использует порты в диапазоне 18080-18090
  for (let port = 18080; port <= 18090; port++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/access-keys`, {
        timeout: 1000
      });
      
      if (response.ok) {
        const data = await response.json();
        console.log(`✅ Found Outline API on port ${port}!`);
        console.log('Response:', JSON.stringify(data, null, 2));
        
        // Пробуем получить статус
        const statusResponse = await fetch(`http://127.0.0.1:${port}/server`);
        if (statusResponse.ok) {
          const status = await statusResponse.json();
          console.log('Server status:', status);
        }
        return port;
      }
    } catch (error) {
      // Порт не отвечает, пробуем следующий
    }
  }
  
  console.log('❌ Outline API not found');
}

testOutlineAPI().catch(console.error);