# Contributing to NextGenRecruit

Thank you for your interest in contributing to NextGenRecruit! This document provides guidelines and instructions for contributing.

## 📋 Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Setup](#development-setup)
- [How to Contribute](#how-to-contribute)
- [Pull Request Process](#pull-request-process)
- [Coding Standards](#coding-standards)
- [Commit Message Convention](#commit-message-convention)
- [Reporting Bugs](#reporting-bugs)
- [Suggesting Features](#suggesting-features)

## Code of Conduct

This project adheres to the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code.

## Getting Started

1. **Fork** the repository on GitHub
2. **Clone** your fork locally:
   ```bash
   git clone https://github.com/YOUR_USERNAME/NextGenRecruit.git
   cd NextGenRecruit
   ```
3. **Create a branch** for your feature or fix:
   ```bash
   git checkout -b feat/your-feature-name
   ```

## Development Setup

### Prerequisites

- Python 3.11+
- Node.js 20+
- MySQL 8.0
- Redis (optional)
- Ollama (for AI features)

### Backend Setup

```bash
cd backend
python -m venv venv
source venv/bin/activate  # or venv\Scripts\activate on Windows
pip install -r requirements.txt

# Copy and configure environment
cp .env.example .env
# Edit .env with your local settings

python start.py
```

### Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

### Running Tests

```bash
# Backend tests
cd backend
pip install pytest pytest-asyncio httpx
pytest tests/ -v

# Frontend linting
cd frontend
npx eslint src/
```

## How to Contribute

### Types of Contributions

- 🐛 **Bug Fixes** — Fix issues and improve stability
- ✨ **Features** — Add new functionality
- 📝 **Documentation** — Improve or add documentation
- 🧪 **Tests** — Add or improve test coverage
- 🎨 **UI/UX** — Improve the user interface and experience
- ⚡ **Performance** — Optimize speed and resource usage
- 🔒 **Security** — Identify and fix security issues

### Areas We'd Love Help With

- Expanding the test suite (currently minimal)
- TypeScript migration for frontend components
- Multi-language interview support
- API documentation improvements
- Docker / Kubernetes deployment optimizations

## Pull Request Process

1. **Ensure** your code follows the [coding standards](#coding-standards)
2. **Update** documentation if your change affects the public API
3. **Add tests** for any new functionality
4. **Run** the existing test suite and ensure all tests pass
5. **Create** a pull request with a clear description of changes

### PR Title Format

Use [Conventional Commits](https://www.conventionalcommits.org/) format:

```
feat: add multi-language interview support
fix: resolve race condition in timer auto-submit
docs: update API endpoint documentation
refactor: extract email service from auth module
test: add unit tests for decision engine
```

## Coding Standards

### Python (Backend)

- Follow [PEP 8](https://pep8.org/) style guidelines
- Maximum line length: 120 characters
- Use type hints for function signatures
- Document public functions with docstrings
- Use `logging` module instead of `print()` statements
- Never hardcode secrets — always use environment variables

### JavaScript/React (Frontend)

- Use functional components with hooks
- Follow ESLint configuration in the project
- Use meaningful component and variable names
- Keep components focused — one responsibility per component
- Use the centralized `api.js` service for all API calls

### General

- Write descriptive commit messages
- Keep pull requests focused and small
- Comment complex logic — explain *why*, not *what*
- Remove debug/console logging before submitting

## Commit Message Convention

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

### Types

| Type | Description |
|------|-------------|
| `feat` | New feature |
| `fix` | Bug fix |
| `docs` | Documentation changes |
| `style` | Code style (formatting, semicolons, etc.) |
| `refactor` | Code refactoring |
| `test` | Adding or updating tests |
| `chore` | Maintenance tasks |
| `perf` | Performance improvements |
| `security` | Security fixes |
| `ci` | CI/CD changes |

### Scopes

Common scopes: `auth`, `ats`, `exam`, `ai-interview`, `decision`, `dashboard`, `ui`, `api`, `docker`, `ci`

## Reporting Bugs

When reporting bugs, please include:

1. **Description** — Clear and concise description
2. **Steps to Reproduce** — Detailed steps to reproduce the issue
3. **Expected Behavior** — What you expected to happen
4. **Actual Behavior** — What actually happened
5. **Environment** — OS, Python/Node version, browser
6. **Screenshots** — If applicable

Use the [Bug Report](https://github.com/YOUR_USERNAME/NextGenRecruit/issues/new?template=bug_report.md) template.

## Suggesting Features

We welcome feature suggestions! Please:

1. **Check** existing issues to avoid duplicates
2. **Describe** the feature and the problem it solves
3. **Provide** examples of how it would work
4. **Consider** the impact on existing functionality

Use the [Feature Request](https://github.com/YOUR_USERNAME/NextGenRecruit/issues/new?template=feature_request.md) template.

---

## Questions?

If you have questions about contributing, feel free to:
- Open a [Discussion](https://github.com/YOUR_USERNAME/NextGenRecruit/discussions)
- Reach out via the issue tracker

Thank you for helping make NextGenRecruit better! 🚀
