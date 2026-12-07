#!/usr/bin/env node
/**
 * 根据 base..head 的 commit 标题 + diff stat，调用百灵生成 PR title + body。
 * Usage: node scripts/generate-pr-overview.mjs <base> <head> <title.out> <body.out>
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [, , base, head, titleOut, bodyOut] = process.argv;
if (!base || !head || !titleOut || !bodyOut) {
  console.error("usage: node scripts/generate-pr-overview.mjs <base> <head> <title.out> <body.out>");
  process.exit(2);
}

const model = process.env.ANT_LING_MODEL || "Ling-3.1-flash";

function loadKey() {
  if (process.env.ANT_LING_API_KEY?.trim()) return process.env.ANT_LING_API_KEY.trim();
  try {
    const line = readFileSync(resolve(process.cwd(), ".env"), "utf8")
      .split("\n")
      .find((l) => l.startsWith("ANT_LING_API_KEY="));
    if (line) return line.slice("ANT_LING_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
  } catch {
    // CI 只走 secrets / env
  }
  return "";
}

const apiKey = loadKey();
if (!apiKey) {
  console.error("ANT_LING_API_KEY missing");
  process.exit(1);
}

const exclude = [":!pnpm-lock.yaml", ":!skills-lock.json", ":!**/*.snap"];
const TITLE_RE = /^(feat|fix|docs|refactor|test|chore|prototype)(\([a-z0-9._/-]+\))?: .+$/i;

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
}

function pack() {
  // shortcut: 不喂 diff。主要改动看 commit + stat；字段级风险会漏。
  const commits = git(["log", "--format=%s", `${base}..${head}`]).trim();
  const stat = git(["diff", "--stat=120", `${base}...${head}`, "--", ".", ...exclude]).trim();
  return ["## Commits", commits || "(none)", "", "## Diff stat", stat || "(none)"].join("\n");
}

const system = `给这个 PR 写 title 和 body。简体中文，不要开场白。
仓库：bilibili 收藏夹双向同步看板。输入只有 commit 标题和 diff stat，没有 diff。不要编造错误码、字段名、性能数字、测试结果。测试命令是 pnpm test，不要写 npm。

输出格式：
1. 第一行：PR title，必须匹配 conventional commits：type(scope): 摘要。type 限 feat|fix|docs|refactor|test|chore|prototype；scope 小写英文/数字，可省略括号；整行 ≤72 字符；不要引号、不要 markdown。
2. 空一行。
3. 下面三段，标题固定且按顺序：
## 概要
## 测试
## 备注与风险

概要：最多两句，讲人能感知到的行为，覆盖这次所有入口，不要只写最近一个 commit。然后一张 mermaid flowchart LR：最多 6 个节点，边上用动词。左边是用户入口，有多条就分叉，右边汇到同一次写回或本地状态变化。节点用中文短语，不要函数名。

测试：正好两行。第一行「结果：没跑」或你实际看到的结果。第二行覆盖了哪类测试、缺哪一类；没有明显缺口就不要第二行。

备注与风险：最多 3 条，每条一行。只留会伤人的：写到 B 站、读路径变了导致界面看错、失败后不能靠 revert 退回。没有就写「无」。

不要截图，不要文件清单，不要第四个标题。`;

async function complete(context) {
  const res = await fetch("https://api.ant-ling.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      stream: true,
      temperature: 0.2,
      thinking: { type: "disabled" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: context },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    throw new Error(`ant-ling ${res.status}: ${(await res.text()).slice(0, 800)}`);
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let content = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let json;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.error) throw new Error(JSON.stringify(json.error).slice(0, 800));
      const delta = json.choices?.[0]?.delta?.content;
      if (delta) content += delta;
    }
  }
  return content.trim();
}

function parse(raw) {
  const text = raw.replace(/^```(?:markdown|md)?\n?/i, "").replace(/\n?```$/, "").trim();
  const nl = text.indexOf("\n");
  const title = (nl === -1 ? text : text.slice(0, nl)).trim().replace(/^#+\s*/, "");
  const body = (nl === -1 ? "" : text.slice(nl + 1)).replace(/^\n+/, "").trim();
  if (!TITLE_RE.test(title)) {
    throw new Error(`title not conventional: ${title}`);
  }
  if (title.length > 72) {
    throw new Error(`title too long (${title.length}): ${title}`);
  }
  if (!body.includes("## 概要") || !body.includes("## 测试") || !body.includes("## 备注与风险")) {
    throw new Error("body missing required sections");
  }
  return { title, body };
}

const context = pack();
console.error(`context_chars=${context.length} model=${model}`);
const { title, body } = parse(await complete(context));
writeFileSync(titleOut, title + "\n");
writeFileSync(bodyOut, body + "\n");
console.error(`title=${title}`);
