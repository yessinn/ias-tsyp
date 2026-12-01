"""Create .env from .env.example on first run, with a random JWT secret. Never overwrites an existing .env."""
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
env = ROOT / ".env"
if not env.exists():
    text = (ROOT / ".env.example").read_text()
    text = text.replace("JWT_SECRET=change-me-to-a-long-random-string", f"JWT_SECRET={secrets.token_hex(32)}")
    env.write_text(text)
    print(".env created with a random JWT secret")
