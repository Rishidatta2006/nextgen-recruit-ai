# demo_config.py
# Configuration for Demo / Test Mode

import os

# Set DEMO_MODE = True to enable /test routes and bypasses
# This allows quick demonstrations without waiting for AI or strict criteria
DEMO_MODE = os.getenv("DEMO_MODE", "True").lower() == "true"
