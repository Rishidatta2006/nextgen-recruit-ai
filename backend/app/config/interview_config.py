"""
config/interview_config.py
--------------------------
Interview question templates, organized by skill tag and category.
These are used by interview_service.generate_interview_questions() to produce
per-candidate, role-specific question sets without any external API.
"""

# Maximum number of interview questions generated per session
MAX_INTERVIEW_QUESTIONS: int = 8
MIN_INTERVIEW_QUESTIONS: int = 5

# ── Skill-specific technical questions ──────────────────────────────────────
# Keys are lowercase skill tags that match job.required_skills values.
SKILL_QUESTIONS: dict = {
    "python": [
        "Explain the difference between a list and a tuple in Python, and when would you use each?",
        "How does Python's GIL (Global Interpreter Lock) affect multithreading performance?",
        "What are Python decorators and how do you implement one?",
        "Explain Python's memory management and garbage collection mechanism.",
        "How would you handle exceptions gracefully in a production Python application?",
        "Describe the difference between `deepcopy` and `shallowcopy` in Python.",
        "What is the purpose of `__init__`, `__str__`, and `__repr__` in Python classes?",
        "How do you optimize a slow Python function that processes large datasets?",
    ],
    "java": [
        "Explain the difference between an abstract class and an interface in Java.",
        "How does Java's garbage collector work, and what are the different GC strategies?",
        "What is the difference between `synchronized` and `volatile` in Java concurrency?",
        "Describe the SOLID principles and how you apply them in Java design.",
        "Explain the Java Collections Framework hierarchy.",
        "What are lambda expressions and streams in Java 8+? Give an example.",
        "How does Spring Boot's dependency injection work under the hood?",
        "What is the difference between checked and unchecked exceptions in Java?",
    ],
    "javascript": [
        "Explain event delegation and how it differs from direct event binding.",
        "What is the event loop in JavaScript and how does it handle async code?",
        "Explain closures and give a practical use case.",
        "What is the difference between `null`, `undefined`, and `NaN`?",
        "How does prototypal inheritance work in JavaScript?",
        "Explain Promises vs async/await. When would you use one over the other?",
        "What are Web Workers and when should you use them?",
        "Describe the differences between `let`, `const`, and `var`.",
    ],
    "react": [
        "Explain the React component lifecycle and when each hook is appropriate.",
        "What is the difference between controlled and uncontrolled components?",
        "How does React's reconciliation algorithm (Virtual DOM diffing) work?",
        "Explain `useCallback` and `useMemo` — when do you actually need them?",
        "How do you manage global state in a React application without Redux?",
        "What are React Server Components and how do they differ from client components?",
        "Explain how `useEffect` cleanup functions work and why they matter.",
        "Describe how you would optimize a React application with large lists.",
    ],
    "sql": [
        "What is the difference between INNER JOIN, LEFT JOIN, and FULL OUTER JOIN?",
        "Explain database indexing and how it affects query performance.",
        "What is the difference between OLTP and OLAP databases?",
        "Explain database normalization and when denormalization is appropriate.",
        "What are window functions in SQL? Give an example use case.",
        "How do you identify and fix a slow SQL query?",
        "Explain the difference between a clustered and non-clustered index.",
        "What is a Common Table Expression (CTE) and how does it differ from a subquery?",
    ],
    "machine learning": [
        "Explain the bias-variance tradeoff and how you manage it practically.",
        "What is cross-validation and why is it important in model evaluation?",
        "Explain the difference between L1 and L2 regularization.",
        "How do you handle class imbalance in a classification problem?",
        "Describe the steps of your typical ML project workflow from data to deployment.",
        "What is gradient boosting? How does XGBoost differ from Random Forest?",
        "Explain precision, recall, F1-score, and when each matters more.",
        "How would you detect and handle data leakage in an ML pipeline?",
    ],
    "deep learning": [
        "Explain backpropagation and how gradients flow through a neural network.",
        "What is the vanishing gradient problem and how do modern architectures address it?",
        "Explain the differences between CNN, RNN, and Transformer architectures.",
        "What is batch normalization and why does it improve training stability?",
        "How does attention mechanism work in Transformer models?",
        "Describe transfer learning and when you would fine-tune vs. freeze layers.",
        "What is dropout and how does it prevent overfitting?",
        "Explain the difference between training loss and validation loss curves.",
    ],
    "data science": [
        "How do you handle missing data in a large dataset?",
        "Explain the steps of exploratory data analysis (EDA) you typically follow.",
        "What statistical tests do you use to check if two samples are significantly different?",
        "How do you communicate an analytical finding to a non-technical stakeholder?",
        "Explain A/B testing — how do you design one and interpret results?",
        "What is feature engineering? Give an example of a feature you created that improved model performance.",
        "How do you detect and handle outliers in a dataset?",
        "Describe a time your data analysis led to a meaningful business decision.",
    ],
    "devops": [
        "Explain the difference between Docker and a virtual machine.",
        "How do you implement a CI/CD pipeline from scratch?",
        "What is Kubernetes, and can you explain pods, services, and deployments?",
        "How do you handle secrets and configuration management in a containerized environment?",
        "Explain blue-green deployments vs. canary deployments.",
        "How do you monitor a production system and set up alerts?",
        "What is infrastructure as code? Which tools have you used?",
        "How would you debug a production outage in a microservices environment?",
    ],
    "aws": [
        "Explain the difference between EC2, ECS, and Lambda.",
        "How do you design a scalable and highly available architecture on AWS?",
        "What is the difference between S3 storage classes?",
        "How does AWS IAM roles and policies work?",
        "Explain auto-scaling groups and how they respond to traffic spikes.",
        "What is AWS VPC and how do subnets and security groups differ?",
        "Describe how you would architect a serverless data pipeline on AWS.",
        "What is CloudFormation and how does it differ from Terraform?",
    ],
    "node.js": [
        "Explain how Node.js's event-driven, non-blocking I/O model works.",
        "What is the difference between `process.nextTick()`, `setImmediate()`, and `setTimeout()`?",
        "How do you handle memory leaks in a Node.js application?",
        "Explain how streams work in Node.js and give a use case.",
        "What is middleware in Express.js and how does the request pipeline work?",
        "How do you secure a Node.js REST API?",
        "Explain clustering in Node.js and why it is needed.",
        "How do you handle errors in async/await-based Node.js code?",
    ],
    "fastapi": [
        "How does FastAPI handle async routes and what's the benefit over synchronous Django views?",
        "Explain dependency injection in FastAPI with a real-world example.",
        "How does Pydantic validation work and how do you customize error messages?",
        "What is the difference between a Background task and an async route in FastAPI?",
        "How do you implement JWT authentication in FastAPI?",
        "Explain how SQLAlchemy sessions work in a FastAPI dependency.",
        "How would you add rate limiting to a FastAPI endpoint?",
        "Describe how you would structure a large FastAPI project.",
    ],
    "nlp": [
        "Explain the difference between stemming and lemmatization.",
        "What is TF-IDF and how does it differ from word embeddings?",
        "How do transformer-based models like BERT differ from earlier RNN-based NLP models?",
        "Explain named entity recognition (NER) and its common approaches.",
        "What is semantic similarity and how would you compute it between two sentences?",
        "How do you handle noisy text (typos, abbreviations) in an NLP pipeline?",
        "Explain the concept of attention in NLP models.",
        "Describe a practical NLP problem you solved and your approach.",
    ],
    "cybersecurity": [
        "Explain the OWASP Top 10 vulnerabilities and how you mitigate them.",
        "What is the difference between symmetric and asymmetric encryption?",
        "How do SQL injection and XSS attacks work? How do you prevent them?",
        "Explain the concept of zero-trust security architecture.",
        "How does OAuth 2.0 work and where is it commonly used?",
        "What is a man-in-the-middle attack and how do TLS certificates prevent it?",
        "Describe your approach to a security audit of a web application.",
        "What are common API security vulnerabilities and how do you address them?",
    ],
}

# ── Generic behavioral + situational questions (always included) ─────────────
BEHAVIORAL_QUESTIONS: list = [
    "Tell me about yourself and what excites you about this role.",
    "Describe a technically challenging project you worked on. What was your contribution?",
    "Tell me about a time you had to meet a tight deadline. How did you manage it?",
    "How do you approach debugging an issue you've never seen before?",
    "Describe a situation where you disagreed with a teammate. How was it resolved?",
    "Where do you see your technical skills in the next 2–3 years?",
    "How do you stay updated with the latest developments in your field?",
    "Describe your ideal work environment and collaboration style.",
]

# ── Fallback questions used when no skill-specific templates match ───────────
FALLBACK_TECHNICAL_QUESTIONS: list = [
    "Walk me through your most recent technical project end-to-end.",
    "How do you approach system design for a scalable web service?",
    "What software development practices (TDD, Agile, etc.) do you follow regularly?",
    "How do you ensure code quality in your projects?",
    "Describe a bug or issue that was particularly difficult to identify and fix.",
    "What does good documentation look like to you?",
    "How do you evaluate and choose between different technology stacks?",
    "Describe your experience with version control and code review processes.",
]
