import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchClient } from "@/components/workbench/WorkbenchClient";

test("工作台充值入口仅传固定老林云来源，在独立标签页打开订阅分类", () => {
  const html = renderToStaticMarkup(<WorkbenchClient defaults={{ quality: "max", complexity: "high" }} />);
  const links = html.match(/<a\b[^>]*>\s*ChatGPT 充值/g) ?? [];
  expect(links.length).toBe(1);
  expect(links[0]).toContain('href="https://shop.laolin.ai/shop/category/708b107d-deed-441a-8df1-313d8fb5bbf9?src=laolinyun"');
  expect(links[0]).toContain('target="_blank"');
  expect(links[0]).toContain('rel="noopener noreferrer"');
});
