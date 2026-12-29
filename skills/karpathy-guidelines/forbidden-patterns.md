# Karpathy Guidelines — Forbidden Patterns

本文件是 [SKILL.md](SKILL.md) 的案例库。每个 case 先给出**明确禁止**的写法，再给出对应的**正面写法**。代码以 Python 为例，规则适用于其他语言。

这些禁令只约束你**新增或修改**的代码。若在任务范围外发现既有代码违反以下模式，按 SKILL.md 第 3 节（Surgical Changes）报告，不要顺手修改。

## 编号索引

| 编号 | 禁止模式 | 对应准则 |
| --- | --- | --- |
| 1.1 | 用猜测填补需求歧义 | Think Before Coding |
| 1.2 | 需求有多种解释时静默选最激进的一种 | Think Before Coding |
| 2.1 | 为一次性代码搭抽象层 | Simplicity First |
| 2.2 | 添加未被要求的配置项 | Simplicity First |
| 2.3 | 为不可能发生的场景写防御性错误处理 | Simplicity First |
| 2.4 | 顺手加入未要求的功能 | Simplicity First |
| 2.5 | 没有测量的过早优化 | Simplicity First |
| 2.6 | 重复实现标准库已有能力 | Simplicity First |
| 3.1 | 修复任务顺手重构或格式化相邻代码 | Surgical Changes |
| 3.2 | 删除与本任务无关的既有死代码 | Surgical Changes |
| 3.3 | 不清理自己制造的孤儿，或清理别人的死代码 | Surgical Changes |
| 4.1 | 只凭“脚本没报错”交付 | Goal-Driven Execution |
| 4.2 | 失败时改测试或判据迁就实现 | Goal-Driven Execution |
| 4.3 | 多步任务没有逐步验证计划 | Goal-Driven Execution |
| 5.1 | 一个函数包办构造、处理、持久化和通知 | Make Responsibilities Clear |
| 5.2 | 注释复述代码，缺少目的和原因 | Make Responsibilities Clear |
| 5.3 | 多层或嵌套推导式 | Make Responsibilities Clear |
| 5.4 | 可变默认参数或共享默认值 | Make Responsibilities Clear |
| 5.5 | 在构造函数里计算派生字段 | Make Responsibilities Clear |
| 5.6 | 把只在本步骤使用的中间值存到对象上 | Make Responsibilities Clear |

## 1. Think Before Coding

### 1.1 用猜测填补需求歧义

需求只说“订阅过期后停用”，没有说明时区。

**禁止写法**

```python
expired = subscription.expires_at < datetime.now()
```

**为什么禁止**：代码把服务器本地时间当成了用户的“过期时间”，部署到不同时区的机器会得到不同结果；这个假设既没有说明，也没有确认。

**正面写法**

```python
# 需求未说明时区。假设（待确认）：数据库存 UTC，按 UTC 时刻判断到期。
expired = subscription.expires_at_utc < datetime.now(timezone.utc)
```

动手前先把时区和日界问题提给用户；若确认按北京时间日界判断，就显式转换后再比较，而不是依赖 `datetime.now()` 的本地时区。

### 1.2 需求有多种解释时静默选最激进的一种

需求是“清理 90 天未登录用户”，没有说明“清理”是停用、归档还是删除。

**禁止写法**

```python
# 直接按最激进解释执行物理删除，没有确认“清理”的含义。
db.execute("DELETE FROM users WHERE last_login_at < ?", (cutoff,))
```

**为什么禁止**：清理可能是停用、归档、匿名化或物理删除；物理删除不可逆，而且用户没有确认过这个解释。

**正面写法**

```python
# 已确认：清理 = 标记停用；物理删除不在本次范围。
db.execute(
    "UPDATE users SET disabled_at = ? WHERE last_login_at < ?",
    (now, cutoff),
)
```

先列出可能的解释及影响，让用户选择；无法确认时，不执行不可逆操作。

## 2. Simplicity First

### 2.1 为一次性代码搭抽象层

需求：把一个用户列表写成 CSV 文件，全项目只有这一处调用。

**禁止写法**

```python
class ExportStrategy(ABC):
    @abstractmethod
    def export(self, users: list[User], path: Path) -> None:
        ...

class CsvExportStrategy(ExportStrategy):
    def export(self, users: list[User], path: Path) -> None:
        with path.open("w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerow(["id", "name"])
            writer.writerows((u.id, u.name) for u in users)

class ExportStrategyFactory:
    @staticmethod
    def create(file_format: str) -> ExportStrategy:
        if file_format == "csv":
            return CsvExportStrategy()
        raise ValueError(f"unsupported format: {file_format}")

def export_users(users: list[User], path: Path) -> None:
    ExportStrategyFactory.create("csv").export(users, path)
```

**为什么禁止**：策略接口、工厂和唯一的具体实现只为一次调用服务，增加一层阅读和修改成本；目前并不存在第二种导出格式。

**正面写法**

```python
def export_users_csv(users: list[User], path: Path) -> None:
    """Write the user list as UTF-8 CSV."""
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "name"])
        writer.writerows((u.id, u.name) for u in users)
```

出现第二个格式且确有复用需求时再抽抽象层。

### 2.2 添加未被要求的配置项

需求：给预约用户发送提醒邮件。

**禁止写法**

```python
def send_reminder(
    user: User,
    template: str = "reminder",
    retries: int = 3,
    backoff_seconds: float = 2.0,
    dry_run: bool = False,
    channels: list[str] | None = None,
) -> None:
    ...
```

**为什么禁止**：这些参数没有调用方、没有需求，却增加接口表面、测试组合和维护解释的成本。

**正面写法**

```python
def send_reminder(user: User) -> None:
    """Send the appointment reminder email."""
    mailer.send(user.email, "reminder")
```

只在调用方确实使用且用户明确要求时才增加参数。

### 2.3 为不可能发生的场景写防御性错误处理

**禁止写法**

```python
try:
    total = sum(item.price for item in order.items)
except Exception:
    logger.exception("failed to calculate total")
    return None
```

**为什么禁止**：对已知有效价格的列表求和不会失败。宽泛捕获把编程错误或脏数据错误变成 `None`，迫使每个调用方处理一个本不该存在的失败分支。

**正面写法**

```python
total = sum(item.price for item in order.items)
```

只在边界处处理真实可能发生的失败，例如外部输入、I/O 或第三方接口；捕获具体异常并显式处理。

### 2.4 顺手加入未要求的功能

需求：根据订单 ID 返回当前状态。

**禁止写法**

```python
@app.get("/orders/{order_id}")
def get_order(
    order_id: int,
    with_history: bool = False,
    with_audit: bool = False,
    as_csv: bool = False,
) -> OrderStatus:
    ...
```

**为什么禁止**：历史、审计、CSV 都不是本次需求；额外的参数、查询逻辑和测试矩阵没有用户可见的价值。

**正面写法**

```python
@app.get("/orders/{order_id}")
def get_order(order_id: int) -> OrderStatus:
    """Return the current status of one order."""
    return order_repo.get_status(order_id)
```

先交付被要求的行为；额外功能另行提出并说明理由。

### 2.5 没有测量的过早优化

需求：展示 SKU 的当前库存；数据只有几百行。

**禁止写法**

```python
_stock_cache: dict[str, int] = {}

def get_stock(sku: str) -> int:
    if sku not in _stock_cache:
        _stock_cache[sku] = stock_repo.get(sku)
    return _stock_cache[sku]
```

**为什么禁止**：没有任何慢的证据就引入缓存，新增了失效和脏数据问题；库存变化后，后续读取会展示旧值。

**正面写法**

```python
def get_stock(sku: str) -> int:
    """Return the current stock level for one SKU."""
    return stock_repo.get(sku)
```

先测量，再优化已证实的热点。如果将来确实需要缓存，同一改动中定义好失效策略。

### 2.6 重复实现标准库已有能力

需求：把可空姓名两端的空白去掉。

**禁止写法**

```python
def clean_name(name: str | None) -> str:
    if name is None:
        return ""
    result = ""
    start = 0
    end = len(name)
    while start < end and name[start] == " ":
        start += 1
    while end > start and name[end - 1] == " ":
        end -= 1
    for i in range(start, end):
        result += name[i]
    return result
```

**为什么禁止**：手写扫描代码更长、更易出错，而且只处理空格，漏掉制表符、换行等其他空白字符。

**正面写法**

```python
def clean_name(name: str | None) -> str:
    """Return the name without surrounding whitespace, or the empty string."""
    return name.strip() if name else ""
```

先查标准库或项目已有工具能否直接完成。

## 3. Surgical Changes

### 3.1 修复任务顺手重构或格式化相邻代码

任务：修复函数名拼写错误 `apply_discout` → `apply_discount`。

**禁止写法**

```diff
-def apply_discout(price, rate):
-    if rate > 1:
-        rate = 1
-    return price * (1 - rate)
+def apply_discount(price: float, discount_rate: float) -> float:
+    """Apply a discount rate to the price."""
+    if discount_rate > 1:
+        discount_rate = 1
+    return price * (1 - discount_rate)
```

**为什么禁止**：重命名参数、加类型注解和文档字符串都不是修复拼写所必需的；这些改动放大 diff，增加评审与冲突成本。

**正面写法**

```diff
-def apply_discout(price, rate):
+def apply_discount(price, rate):
     if rate > 1:
         rate = 1
     return price * (1 - rate)
```

同步更新因这次重命名而失效的调用点属于本次改动；其他重命名和格式调整不做。

### 3.2 删除与本任务无关的既有死代码

任务：新增一个筛选活跃用户的函数。

**禁止写法**

```diff
-from legacy import format_old_user
 import json

+def active_users(users):
+    return [user for user in users if user.is_active]
-
-def format_old_user(user):
-    return f"{user.id}: {user.name}"
```

**为什么禁止**：删除既有导入和函数与任务无关，可能破坏视野之外的调用方，也让 diff 混入难以复核的改动。

**正面写法**

```diff
 import json

+def active_users(users):
+    return [user for user in users if user.is_active]
```

保留无关代码，并在回复中说明发现了哪些遗留问题。

### 3.3 不清理自己制造的孤儿，或清理别人的死代码

场景：把订单导出从 JSON 改为返回字典。改动前文件里还存在早已未使用的 `import pickle`。

**禁止写法**

```python
import json       # 本次改动后已失去用途，却留在原处
import pickle

def export_order(order):
    return order.to_dict()
```

**为什么禁止**：`json` 是被本次改动变成孤儿的导入，应当删除。另一个同样禁止的做法，是因为这次改动与 `pickle` 无关就顺手删掉它；那是既有死代码，不属于本次清理范围。

**正面写法**

```python
import pickle  # 原有未使用导入：保留，并在回复中说明

def export_order(order):
    return order.to_dict()
```

只删除由你的改动直接造成、并且确认已无引用的导入、变量和函数。

## 4. Goal-Driven Execution

### 4.1 只凭“脚本没报错”交付

任务：修复折扣率大于 1 时出现负价格的问题。

**禁止写法**

```bash
# 改完代码后运行一次入口脚本，没有报错就认为修好了。
python3 main.py
```

**为什么禁止**：“没有崩溃”不等于目标达成；这个命令没有覆盖折扣率大于 1 的输入，缺陷可能仍然存在。

**正面写法**

```python
# 先写一个当前会失败的用例。
def test_discount_rate_above_one_never_makes_price_negative():
    assert apply_discount(100, 1.2) == 0
```

先复现失败，再修复，最后确认失败转为通过。

### 4.2 失败时改测试或判据迁就实现

任务：修复 `parse_price` 对千分位逗号的处理。

**禁止写法**

```diff
 def test_parse_price():
-    assert parse_price("1,200") == 1200
+    assert parse_price("1,200") == 1
```

**为什么禁止**：把成功判据改弱以匹配错误输出，掩盖了真正的解析缺陷，后续所有依赖该函数的地方都会受影响。

**正面写法**

```python
def parse_price(text: str) -> int:
    """Parse a price written with thousands separators."""
    return int(text.replace(",", ""))
```

保留判据并修复实现；只有需求本身经用户确认变更时，才修改测试期望。

### 4.3 多步任务没有逐步验证计划

**禁止写法**

```text
1. 改解析器
2. 改导出
3. 测试
```

**为什么禁止**：没有给每一步定义成功判据，最后一步失败时无法判断是哪次改动导致的，也无法独立循环验证。

**正面写法**

```text
1. 修复 parse_price 对千分位逗号的处理 → verify: 新增用例先失败、修复后通过
2. 让导出调用 parse_price → verify: 导出相关测试通过
3. 删除旧的逗号处理分支 → verify: 全量测试通过，diff 只剩相关改动
```

每步既要有动作，也要有可执行的验证方式。

## 5. Make Responsibilities Clear

### 5.1 一个函数包办构造、处理、持久化和通知

**禁止写法**

```python
def import_users(path):
    users = []
    seen = set()
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            email = (row.get("email") or "").strip().lower()
            if not email or email in seen:
                continue
            seen.add(email)
            users.append({"name": row["name"].strip(), "email": email})
    for user in users:
        db.execute("INSERT INTO users(name, email) VALUES (?, ?)", (user["name"], user["email"]))
        mailer.send(user["email"], "Welcome")
    return users
```

**为什么禁止**：读取、清洗、入库和发信混在一个函数里；无法单独测试清洗规则，也无法只替换其中一个步骤。

**正面写法**

```python
def read_user_rows(path):
    """Read raw user rows from a CSV file."""
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))

def clean_users(rows):
    """Normalize emails and drop rows with no email or a duplicate email."""
    users = []
    seen = set()
    for row in rows:
        email = (row.get("email") or "").strip().lower()
        if not email or email in seen:
            continue
        seen.add(email)
        users.append({"name": row["name"].strip(), "email": email})
    return users

def import_users(path):
    """Persist cleaned users and send each a welcome mail."""
    users = clean_users(read_user_rows(path))
    for user in users:
        db.execute("INSERT INTO users(name, email) VALUES (?, ?)", (user["name"], user["email"]))
        mailer.send(user["email"], "Welcome")
    return users
```

每个函数名说明它负责的单一步骤，并用短 docstring 说明目的。

### 5.2 注释复述代码，缺少目的和原因

**禁止写法**

```python
def normalize_sku(sku):
    # replace spaces and convert to uppercase
    return sku.replace(" ", "").upper()
```

**为什么禁止**：注释只是把代码翻译成英文，没有说明为什么需要规范化、这个规则保护了什么；函数也没有说明用途。

**正面写法**

```python
def normalize_sku(sku: str) -> str:
    """Return the lookup key used for SKU matching."""
    # Inventory stores SKUs without spaces and compares case-insensitively.
    # Without this normalization, "AB 12" and "ab12" miss the same stock row.
    return sku.replace(" ", "").upper()
```

函数名和 docstring 说明用途，注释只解释不明显的规则以及违反规则会出什么问题。

### 5.3 多层或嵌套推导式

**禁止写法**

```python
names = [
    user.name
    for group in groups
    if group.active
    for user in group.members
    if user.role == "admin"
]
```

**为什么禁止**：多层嵌套的读取顺序和过滤条件不易检查，后续加一个条件或提前退出时容易写错；这种逻辑不适合压缩成推导式。

**正面写法**

```python
def active_admin_names(groups: list[Group]) -> list[str]:
    """Return names of admins in active groups, in group order."""
    names = []
    for group in groups:
        if not group.active:
            continue
        for user in group.members:
            if user.role == "admin":
                names.append(user.name)
    return names
```

保留一目了然的一行推导式；多层嵌套逻辑改为显式 `for` 循环。

### 5.4 可变默认参数或共享默认值

**禁止写法**

```python
class SearchQuery:
    def __init__(self, filters=[]):
        self.filters = filters
```

**为什么禁止**：不传 `filters` 的所有实例共享同一个列表，一个请求追加的筛选条件会泄漏到另一个请求。写成 dataclass 字段 `filters: list[str] = []` 还会在类定义时直接报错。

**正面写法**

```python
@dataclass
class SearchQuery:
    filters: list[str] = field(default_factory=list)
```

dataclass 使用 `field(default_factory=...)`；普通函数或类用 `None` 作为哨兵，再在函数体内创建新容器。

### 5.5 在构造函数里计算派生字段

**禁止写法**

```python
class Report:
    def __init__(self, rows):
        self.rows = rows
        self.total = sum(row.amount for row in rows)
```

**为什么禁止**：`total` 是 `rows` 的派生值；构造时算好之后，只要 `rows` 变化，`total` 就会过期，读者也无法判断两个字段何时一致。

**正面写法**

```python
@dataclass
class Report:
    rows: list[Row]

    def total(self) -> Decimal:
        """Return the sum of all row amounts."""
        return sum(row.amount for row in self.rows)
```

让派生值在真正需要它的步骤中计算；构造函数只接收必需输入并保存状态本身。

### 5.6 把只在本步骤使用的中间值存到对象上

**禁止写法**

```python
class ImportJob:
    def run(self, path: str) -> list[User]:
        self.raw_rows = read_rows(path)
        self.cleaned_users = clean(self.raw_rows)
        self.saved_users = save(self.cleaned_users)
        return self.saved_users
```

**为什么禁止**：三个中间值都只服务于这一次调用，却变成对象状态；复用对象时容易残留旧数据，后续读者也分不清哪些字段在哪个步骤之后才有效。

**正面写法**

```python
class ImportJob:
    def run(self, path: str) -> list[User]:
        """Read, clean, save, and return the users from one CSV file."""
        raw_rows = read_rows(path)
        users = clean(raw_rows)
        return save(users)
```

中间值保持为局部变量，只返回调用方需要的值；后续步骤确实需要时再显式保存，并说明它何时有效。
