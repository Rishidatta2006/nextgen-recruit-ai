# demo_config.py
# Configuration for Demo / Test Mode

import os

# Set DEMO_MODE = True explicitly in local development to enable demo flags.
# Defaults to False (fail-safe).
DEMO_MODE = os.getenv("DEMO_MODE", "False").lower() == "true"
