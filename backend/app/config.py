"""App settings read from environment / .env. Nothing secret is hard-coded for production use."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]  # gpc-erp/


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    database_url: str = f"sqlite:///{ROOT / 'data' / 'gpc.db'}"
    # Demo default only. `make demo` writes a random secret into .env on first run.
    jwt_secret: str = "dev-only-secret-change-me-in-env-0123456789"
    jwt_expire_minutes: int = 480
    cors_origins: str = "http://localhost:5173"
    hardware_mode: str = "fake"  # fake | mqtt (appendix A)
    demo_mode: bool = True
    photo_dir: Path = ROOT / "data" / "photos"
    seed_dir: Path = ROOT / "data" / "seed"
    accounts_file: Path = ROOT / "data" / "accounts.csv"  # emails + passwords, written at reset, never committed
    dev_password: str = ""  # tests only: every account gets this password and no file is written
    max_photo_bytes: int = 5 * 1024 * 1024
    # Groq (chatbot checks). Empty = the proxy injects it (cloud session) or rule checks only (offline).
    groq_api_key: str = ""
    groq_model: str = "qwen/qwen3.8-27b"


settings = Settings()
# A relative SQLite path in .env (sqlite:///data/gpc.db) is relative to the project root, not the cwd.
if settings.database_url.startswith("sqlite:///") and not settings.database_url.startswith("sqlite:////"):
    settings.database_url = f"sqlite:///{ROOT / settings.database_url[len('sqlite:///'):]}"
if not settings.photo_dir.is_absolute():
    settings.photo_dir = ROOT / settings.photo_dir
