"""Send inert input to an explicitly selected engine, without a shell."""

import json
import subprocess


def run_cli(cli, document, args) -> str:
    command = [cli] if isinstance(cli, str) else list(cli)
    result = subprocess.run(
        [*command, *args],
        input=document if isinstance(document, str) else json.dumps(document, allow_nan=False),
        encoding="utf-8",
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=600,
    )
    if result.returncode and not (args[0] == "audit" and result.returncode == 1 and result.stdout):
        raise ValueError(result.stderr or "Lyranim CLI failed")
    return result.stdout
