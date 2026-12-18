import axios from "axios";

const SERVICES = [
  "https://api.ipify.org?format=json",
  "https://api64.ipify.org?format=json",
  "https://ifconfig.me/ip",
];

const IPV4_OR_V6 = /^[0-9a-fA-F:.]{3,45}$/;

/**
 * Внешний IP сервера, с которого бот ходит на биржи (его нужно добавлять в
 * белый список API-ключей). Наружу не отправляются никакие данные, кроме самого запроса.
 */
export async function getPublicIp(): Promise<string> {
  const errors: string[] = [];
  for (const url of SERVICES) {
    try {
      const res = await axios.get(url, { timeout: 5000, responseType: "text", transformResponse: (d) => d });
      const body = String(res.data).trim();
      const ip = body.startsWith("{") ? String(JSON.parse(body).ip ?? "") : body;
      if (IPV4_OR_V6.test(ip)) return ip;
      errors.push(`${url}: неожиданный ответ`);
    } catch (err: any) {
      errors.push(`${url}: ${err.message}`);
    }
  }
  throw new Error(`Не удалось определить IP (${errors.join("; ")})`);
}
