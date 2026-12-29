#!/usr/bin/env python3
"""Render structured session findings with the shared standalone HTML layout."""

import argparse
from html import escape
import json
from pathlib import Path
import re
from string import Template

TEMPLATE = Path(__file__).resolve().parents[1] / "assets" / "report.html"
CATEGORIES = {
    "code": ("C", "编码原则", "原则类"),
    "doc": ("D", "文档维护", "原则类"),
    "test": ("T", "验证与审查", "原则类"),
    "domain": ("K", "领域知识", "领域类"),
}
STATUSES = {
    "已确认": "ok", "待验证": "warn", "已确认（部分）": "warn",
    "冲突待确认": "risk", "已覆盖": "covered",
}


def inline(value):
    """Escape user text; support inline code and explicit line breaks."""
    parts = re.split(r"`([^`\n]+)`", value)
    return "".join(
        f"<code>{escape(part)}</code>" if index % 2 else escape(part).replace("\n", "<br>")
        for index, part in enumerate(parts)
    )


def items(values, empty):
    return "".join(f"<li>{inline(value)}</li>" for value in values or [empty])


def table(caption, headings, rows, css_class=""):
    header = "".join(f'<th scope="col">{heading}</th>' for heading in headings)
    return (
        f'<div class="table-wrap"><table class="{css_class}"><caption>{caption}</caption>'
        f"<thead><tr>{header}</tr></thead><tbody>{''.join(rows)}</tbody></table></div>"
    )


def row(*cells):
    return "<tr>" + "".join(f"<td>{cell}</td>" for cell in cells) + "</tr>"


def experience(entry, identifier):
    status = entry["status"]
    return (
        f'<tr id="{identifier}"><td class="id">{identifier}<small>{inline(entry["topic"])}</small>'
        f'<div class="exp-title">{inline(entry["title"])}</div></td>'
        f'<td><strong>{inline(entry["stage"])}</strong><br>触发：{inline(entry["trigger"])}</td>'
        f'<td>{inline(entry["action"])}<br>落点：{inline(entry["application"])}</td>'
        f'<td>{inline(entry["done"])}</td>'
        f'<td><span class="pill {STATUSES[status]}">{status}</span>'
        f'<span class="evid"><b>理由：</b>{inline(entry["reason"])}</span>'
        f'<span class="evid"><b>证据：</b>{inline(entry["evidence"])}</span>'
        f'<span class="scope">适用范围：{inline(entry["scope"])}</span></td></tr>'
    )


def render(report):
    groups = report["categories"]
    navigation = ['<a href="#summary">摘要</a>']
    cards, overview, sections = [], [], []
    entry_ids = set()
    for name, (prefix, label, group_label) in CATEGORIES.items():
        group = groups[name]
        entries = group["entries"]
        count = len(entries)
        target = inline(group["target"])
        navigation.append(f'<a href="#{name}">{name} · {count}</a>')
        cards.append(
            f'<div class="card"><div class="kicker">{group_label} · {name} · {label}</div>'
            f'<a href="#{name}"><div class="big">{count}</div>'
            f'<div class="target">目标：{target}</div></a></div>'
        )
        overview.append(row(f'<a href="#{name}">{name}</a>', str(count), target,
                            inline(group["overview"]) if count else "暂无"))
        rows = []
        for number, entry in enumerate(entries, start=1):
            identifier = f"{prefix}{number}"
            rows.append(experience(entry, identifier))
            entry_ids.add(identifier)
        content = table(
            f"{name} 类经验：一条经验一行。",
            ("经验", "下一轮使用（环节 / 触发）", "改进动作与应用落点", "完成判据", "依据、状态与适用范围"),
            rows, "exp",
        ) if rows else '<p class="callout">暂无有证据支持的经验。</p>'
        sections.append(
            f'<section id="{name}"><h2>{name} <span class="count">{count} 条</span></h2>'
            f'<p class="section-note">{group_label}。{label}。目标文件：{target}</p>{content}</section>'
        )

    navigation.extend(['<a href="#updates">建议更新</a>', '<a href="#coverage">待验证与来源覆盖</a>'])
    update_rows = []
    for update in report["updates"]:
        identifier, action = update["experience"], update["action"]
        if identifier not in entry_ids or action not in ("add", "update", "delete"):
            raise ValueError(f"无效的更新动作或经验编号：{action!r}, {identifier!r}")
        update_rows.append(
            f'<tr><td class="u-ref"><a href="#{identifier}">{identifier}</a></td>'
            f'<td>{inline(update["target"])}</td><td><span class="badge-{action}">{action}</span></td>'
            f'<td>{inline(update["text"])}</td></tr>'
        )
    updates = table(
        "更新动作：增加条款（add）、修订条款（update）、删除条款（delete）。",
        ("经验", "更新对象（文件 / 章节）", "动作", "更新内容"), update_rows, "updates-table",
    ) if update_rows else '<p class="callout">暂无建议更新。</p>'
    covered = report["covered"]
    sources = [
        row(*(inline(source[field]) for field in ("platform", "session", "range", "status", "notes")))
        for source in report["sources"]
    ]
    files = "".join(
        f'<dt>{inline(file["label"])}</dt><dd>{inline(file["detail"])}</dd>'
        for file in report["files"]
    )
    return Template(TEMPLATE.read_text(encoding="utf-8")).substitute(
        subtitle=inline(report["subtitle"]),
        metadata="".join(f"<span>{inline(value)}</span>" for value in [
            *report["metadata"], "生成时间 " + report["generated_at"],
        ]),
        lead=inline(report["lead"]),
        navigation='<span class="sep">/</span>'.join(navigation),
        locator_note=inline(report["locator_note"]),
        cards="".join(cards),
        summary=items(report["summary"], "暂无有证据支持的结论。"),
        overview=table("四类经验的目标文件与状态。", ("类别", "条数", "主要目标文件与章节", "状态概览"), overview),
        categories="".join(sections),
        updates=updates,
        covered=f'<div class="callout"><strong>已覆盖：</strong>{inline(covered)}</div>' if covered else "",
        pending=items(report["pending"], "暂无待验证事项。"),
        sources=table(
            "按平台与会话逐项列出读取状态，包含未返回的 ID。",
            ("平台", "会话 / 项目", "读取范围", "状态", "限制与备注"), sources,
        ),
        files=files or "<dt>项目文件</dt><dd>本次未对照项目文件。</dd>",
        limits=inline(report["limits"]),
        generated_at=inline(report["generated_at"]),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="UTF-8 JSON report data")
    parser.add_argument("output", type=Path, help="Standalone HTML output path")
    args = parser.parse_args()
    try:
        report = json.loads(args.data.read_text(encoding="utf-8"))
        args.output.write_text(render(report), encoding="utf-8")
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser.exit(1, f"报告生成失败：{error}\n")


if __name__ == "__main__":
    main()
