"""Parse input strings using the standard AST. Never import inspected modules."""
import ast
import json
import resource
import sys


def analyze(text):
    definitions, references, imports, routes = [], [], [], []
    truncated = False

    def add(rows, limit, kind, name, node, scope=""):
        nonlocal truncated
        if not isinstance(name, str) or len(name) > 160:
            return
        if len(rows) >= limit:
            truncated = True
            return
        row = [kind, name, node.lineno, node.end_lineno, node.col_offset + 1]
        if scope:
            row.append(scope)
        rows.append(row)

    stack = [(ast.parse(text), "", None)]
    visited = 0
    while stack and visited < 40000:
        node, scope, parent = stack.pop()
        visited += 1
        child_scope = scope
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            kind = "class" if isinstance(node, ast.ClassDef) else (
                "method" if isinstance(parent, ast.ClassDef) else "function"
            )
            add(definitions, 96, kind, node.name, node)
            child_scope = node.name
            for decorator in node.decorator_list:
                if not isinstance(decorator, ast.Call) or not isinstance(decorator.func, ast.Attribute):
                    continue
                method, receiver = decorator.func.attr, decorator.func.value
                if (isinstance(receiver, ast.Name) and receiver.id in {"app", "router", "bp"}
                        and method in {"route", "get", "post", "put", "patch", "delete"}
                        and decorator.args):
                    route = decorator.args[0]
                    if isinstance(route, ast.Constant) and isinstance(route.value, str) and route.value.startswith("/"):
                        add(routes, 32, method.upper(), route.value, route)
        elif isinstance(node, ast.Import):
            for alias in node.names:
                add(imports, 64, "python", alias.name, alias)
        elif isinstance(node, ast.ImportFrom):
            module = "." * node.level + (node.module or "")
            add(imports, 64, "python", module, node)
            for alias in node.names:
                if alias.name != "*":
                    separator = "." if node.module else ""
                    add(imports, 64, "python-member", module + separator + alias.name, alias)
        elif isinstance(node, ast.Call):
            callee = node.func
            name = callee.id if isinstance(callee, ast.Name) else getattr(callee, "attr", None)
            add(references, 192, "call", name, callee, scope)
        elif isinstance(node, ast.Assign) and isinstance(parent, ast.Module):
            if (any(isinstance(target, ast.Name) and target.id == "__all__" for target in node.targets)
                    and isinstance(node.value, (ast.List, ast.Tuple))):
                for item in node.value.elts:
                    if isinstance(item, ast.Constant):
                        add(definitions, 96, "export", item.value, item)
        elif isinstance(node, ast.Name) and not (isinstance(parent, ast.Call) and parent.func is node):
            if isinstance(node.ctx, ast.Load):
                add(references, 192, "identifier", node.id, node, scope)
            elif isinstance(parent, (ast.Assign, ast.AnnAssign)):
                add(definitions, 96, "variable", node.id, node)
        stack.extend((child, child_scope, node) for child in reversed(list(ast.iter_child_nodes(node))))
    return dict(definitions=definitions, references=references, imports=imports,
                routes=routes, truncated=truncated or bool(stack))


resource.setrlimit(resource.RLIMIT_AS, (128 * 1024 * 1024, 128 * 1024 * 1024))
results = []
syntax = sys.argv[1:] == ["--syntax"]
for _, source in json.load(sys.stdin):
    try:
        if syntax:
            ast.parse(source)
            results.append({"kind": "ok"})
        else:
            results.append(analyze(source))
    except SyntaxError as error:
        results.append({"kind": "syntax", "code": "SyntaxError", "line": error.lineno,
                        "column": error.offset} if syntax else None)
    except (ValueError, RecursionError, MemoryError):
        results.append({"kind": "worker-limit"} if syntax else None)
json.dump(results, sys.stdout, ensure_ascii=True)
