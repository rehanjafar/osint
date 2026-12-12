"""Keep existing refresh commands on the same validated archive path as the CLI."""
from pathlib import Path
import subprocess

if __name__ == "__main__":
    subprocess.run(
        ["cargo", "run", "--locked", "--", "refresh"],
        cwd=Path(__file__).resolve().parent,
        check=True,
    )
