import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "cuestage-setup", version: "1.0.0" });
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [process.argv[2]],
    stderr: "ignore",
  }));
  const result = await client.callTool({ name: "cuestage_get_style_packs", arguments: {} });
  if (result.isError) throw new Error();
  const catalog = JSON.parse(result.content[0].text);
  if (!Array.isArray(catalog.packs)) throw new Error();
  console.log("Studio ответила через MCP. Доступно оформлений: " + catalog.packs.length + ".");
} catch {
  console.error("Нет ответа каталога. Проверьте адрес Studio, сеть и личный ключ.");
  process.exitCode = 1;
} finally {
  await client.close();
}
