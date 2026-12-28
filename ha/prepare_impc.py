"""从原版组件生成 HA 私有配置，不运行原版代码，不打印配置内容。"""

import ast
import os
from pathlib import Path
import sys


def prepare(source, config):
    tree = ast.parse(source.read_text(encoding="utf-8"))
    values = [
        node.value.value
        for func in ast.walk(tree)
        if isinstance(func, ast.FunctionDef) and func.name == "encrypt_account_number"
        for node in func.body
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant)
        and any(isinstance(t, ast.Name) and t.id == "key" for t in node.targets)
    ]
    if len(values) != 1 or not isinstance(values[0], bytes) or len(values[0]) != 16:
        raise ValueError("原组件格式不匹配，请先核对版本")
    target = config / ".qiguang_impc.key"
    with os.fdopen(os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as output:
        output.write(values[0])


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("用法：python3 prepare_impc.py 原组件的mdej_api.py HA配置目录")
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))
