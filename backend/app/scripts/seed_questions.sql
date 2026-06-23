-- ============================================================
-- Exam Database Seed Script
-- Run this in MySQL Workbench or CLI BEFORE starting the server
-- ============================================================

CREATE DATABASE IF NOT EXISTS examdatabase;
USE examdatabase;

-- Create question_bank table
CREATE TABLE IF NOT EXISTS question_bank (
    question_id INT PRIMARY KEY AUTO_INCREMENT,
    question_text TEXT NOT NULL,
    skill_tag VARCHAR(100) NOT NULL,
    topic VARCHAR(100),
    difficulty_level ENUM('easy', 'medium', 'hard') NOT NULL,
    question_type ENUM('MCQ', 'coding') NOT NULL DEFAULT 'MCQ',
    option_a TEXT,
    option_b TEXT,
    option_c TEXT,
    option_d TEXT,
    correct_answer VARCHAR(10),
    validation_status ENUM('pending', 'approved') DEFAULT 'pending',
    created_by INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- PYTHON QUESTIONS (10 questions: 4 easy, 4 medium, 2 hard)
-- ============================================================
INSERT INTO question_bank (question_text, skill_tag, topic, difficulty_level, question_type, option_a, option_b, option_c, option_d, correct_answer, validation_status) VALUES
('What is the output of print(type([]))?', 'Python', 'Data Types', 'easy', 'MCQ', "<class 'list'>", "<class 'array'>", "<class 'tuple'>", "<class 'dict'>", 'A', 'approved'),
('Which keyword is used to define a function in Python?', 'Python', 'Functions', 'easy', 'MCQ', 'function', 'def', 'fun', 'define', 'B', 'approved'),
('What does len() function return?', 'Python', 'Built-in Functions', 'easy', 'MCQ', 'Length of string only', 'Number of characters', 'Number of items in an object', 'Size in bytes', 'C', 'approved'),
('Which of the following is a mutable data type in Python?', 'Python', 'Data Types', 'easy', 'MCQ', 'tuple', 'string', 'list', 'int', 'C', 'approved'),
('What is a lambda function in Python?', 'Python', 'Functions', 'medium', 'MCQ', 'A function defined with def keyword', 'An anonymous function defined with lambda keyword', 'A built-in Python function', 'A function that returns None', 'B', 'approved'),
('What is the difference between deepcopy and shallow copy in Python?', 'Python', 'Memory Management', 'medium', 'MCQ', 'No difference', 'Shallow copy copies all nested objects, deepcopy does not', 'Deepcopy creates an independent copy of nested objects; shallow copy does not', 'Deepcopy is faster', 'C', 'approved'),
('Which Python decorator is used to define a class method?', 'Python', 'OOP', 'medium', 'MCQ', '@staticmethod', '@classmethod', '@property', '@method', 'B', 'approved'),
('What is the purpose of __init__ in Python classes?', 'Python', 'OOP', 'medium', 'MCQ', 'To destroy an object', 'To initialize object attributes when an object is created', 'To call parent class methods', 'To import modules', 'B', 'approved'),
('Explain the GIL (Global Interpreter Lock) in Python.', 'Python', 'Concurrency', 'hard', 'MCQ', 'A lock that prevents multiple threads from executing Python bytecode simultaneously', 'A garbage collection mechanism', 'A memory allocation strategy', 'A Python security feature', 'A', 'approved'),
('What is a Python generator and how is it different from a regular function?', 'Python', 'Generators', 'hard', 'MCQ', 'A generator returns all values at once using return', 'A generator uses yield to produce values lazily, one at a time', 'A generator is a class that produces values', 'Generators and functions are identical', 'B', 'approved');

-- ============================================================
-- SQL QUESTIONS (10 questions: 4 easy, 4 medium, 2 hard)
-- ============================================================
INSERT INTO question_bank (question_text, skill_tag, topic, difficulty_level, question_type, option_a, option_b, option_c, option_d, correct_answer, validation_status) VALUES
('Which SQL command is used to retrieve data from a database?', 'SQL', 'DML', 'easy', 'MCQ', 'INSERT', 'UPDATE', 'SELECT', 'DELETE', 'C', 'approved'),
('What does the WHERE clause do in SQL?', 'SQL', 'Filtering', 'easy', 'MCQ', 'Sorts the result', 'Groups rows', 'Filters rows based on a condition', 'Joins tables', 'C', 'approved'),
('Which SQL keyword removes duplicate rows from a result set?', 'SQL', 'Querying', 'easy', 'MCQ', 'UNIQUE', 'DISTINCT', 'FILTER', 'REMOVE', 'B', 'approved'),
('What is a PRIMARY KEY in SQL?', 'SQL', 'Constraints', 'easy', 'MCQ', 'A key that can have NULL values', 'A unique identifier for each row in a table', 'A foreign key reference', 'An index only', 'B', 'approved'),
('What is the difference between INNER JOIN and LEFT JOIN?', 'SQL', 'Joins', 'medium', 'MCQ', 'No difference', 'INNER JOIN returns only matching rows; LEFT JOIN returns all rows from left table and matched rows from right', 'LEFT JOIN returns only the left table', 'INNER JOIN returns all rows from both tables', 'B', 'approved'),
('What is a subquery in SQL?', 'SQL', 'Subqueries', 'medium', 'MCQ', 'A query that creates a new table', 'A query nested inside another query', 'A stored procedure', 'A query that deletes data', 'B', 'approved'),
('What does GROUP BY do in SQL?', 'SQL', 'Aggregation', 'medium', 'MCQ', 'Filters rows', 'Sorts results', 'Groups rows with the same values into summary rows', 'Joins two tables', 'C', 'approved'),
('What is the purpose of the HAVING clause?', 'SQL', 'Aggregation', 'medium', 'MCQ', 'Same as WHERE', 'Filters groups after GROUP BY aggregation', 'Sorts the result set', 'Creates indexes', 'B', 'approved'),
('What is database normalization and what are the first three normal forms?', 'SQL', 'Design', 'hard', 'MCQ', 'Normalization is data compression; 1NF, 2NF, 3NF refer to compression levels', 'Normalization eliminates redundancy; 1NF: atomic values; 2NF: full functional dependency; 3NF: no transitive dependency', 'Normalization adds redundancy for performance; no normal forms exist', 'Normalization is indexing strategy', 'B', 'approved'),
('What is the difference between DELETE, TRUNCATE and DROP?', 'SQL', 'DML/DDL', 'hard', 'MCQ', 'All three are identical', 'DELETE removes specific rows and can be rolled back; TRUNCATE removes all rows fast and cannot; DROP removes the table itself', 'TRUNCATE and DELETE are the same', 'DROP only removes constraints', 'B', 'approved');

-- ============================================================
-- JAVASCRIPT QUESTIONS (10 questions: 4 easy, 3 medium, 3 hard)
-- ============================================================
INSERT INTO question_bank (question_text, skill_tag, topic, difficulty_level, question_type, option_a, option_b, option_c, option_d, correct_answer, validation_status) VALUES
('Which keyword declares a block-scoped variable in JavaScript?', 'JavaScript', 'Variables', 'easy', 'MCQ', 'var', 'let', 'int', 'variable', 'B', 'approved'),
('What does === check in JavaScript?', 'JavaScript', 'Operators', 'easy', 'MCQ', 'Value only', 'Type only', 'Value and type (strict equality)', 'Reference equality', 'C', 'approved'),
('What is the output of typeof null in JavaScript?', 'JavaScript', 'Data Types', 'easy', 'MCQ', '"null"', '"undefined"', '"object"', '"boolean"', 'C', 'approved'),
('What is an arrow function in JavaScript?', 'JavaScript', 'Functions', 'easy', 'MCQ', 'A function using the arrow keyword', 'A shorter syntax for function expressions using =>', 'A recursive function', 'A generator function', 'B', 'approved'),
('What is the event loop in JavaScript?', 'JavaScript', 'Async', 'medium', 'MCQ', 'A loop that iterates over DOM events', 'A mechanism that handles asynchronous callbacks by checking the call stack and callback queue', 'A CSS animation loop', 'A database polling mechanism', 'B', 'approved'),
('What is the difference between null and undefined in JavaScript?', 'JavaScript', 'Data Types', 'medium', 'MCQ', 'They are identical', 'undefined means a variable is declared but not assigned; null is an intentional absence of value', 'null means undeclared variable', 'undefined is only returned by functions', 'B', 'approved'),
('What is Promise in JavaScript?', 'JavaScript', 'Async', 'medium', 'MCQ', 'A synchronous operation wrapper', 'An object representing the eventual completion or failure of an asynchronous operation', 'A loop construct', 'A data structure', 'B', 'approved'),
('What is closure in JavaScript?', 'JavaScript', 'Scope', 'hard', 'MCQ', 'A way to close the browser window', 'A function that has access to its outer function scope even after the outer function has returned', 'A method to terminate loops', 'A type of JavaScript class', 'B', 'approved'),
('Explain prototypal inheritance in JavaScript.', 'JavaScript', 'OOP', 'hard', 'MCQ', 'JavaScript uses class-based inheritance only', 'Objects inherit properties directly from other objects via the prototype chain', 'JavaScript does not support inheritance', 'Prototypes are only used in TypeScript', 'B', 'approved'),
('What is the difference between call, apply, and bind?', 'JavaScript', 'Functions', 'hard', 'MCQ', 'They are identical', 'call invokes with individual args; apply with array of args; bind returns a new function with this bound', 'bind calls immediately; call binds only', 'apply is deprecated', 'B', 'approved');

-- ============================================================
-- FASTAPI QUESTIONS (10 questions: 3 easy, 4 medium, 3 hard)
-- ============================================================
INSERT INTO question_bank (question_text, skill_tag, topic, difficulty_level, question_type, option_a, option_b, option_c, option_d, correct_answer, validation_status) VALUES
('What Python framework is FastAPI built on top of?', 'FastAPI', 'Basics', 'easy', 'MCQ', 'Django', 'Flask', 'Starlette', 'Tornado', 'C', 'approved'),
('What decorator is used to create a GET endpoint in FastAPI?', 'FastAPI', 'Routing', 'easy', 'MCQ', '@app.get()', '@app.fetch()', '@app.read()', '@route.get()', 'A', 'approved'),
('What is automatic API documentation in FastAPI served at by default?', 'FastAPI', 'Docs', 'easy', 'MCQ', '/api/docs', '/docs and /redoc', '/swagger', '/openapi', 'B', 'approved'),
('What is Depends() used for in FastAPI?', 'FastAPI', 'Dependency Injection', 'medium', 'MCQ', 'To import modules', 'Dependency injection — injects dependencies like DB sessions or current user', 'To define middleware', 'To handle errors', 'B', 'approved'),
('What is Pydantic used for in FastAPI?', 'FastAPI', 'Validation', 'medium', 'MCQ', 'Database ORM', 'Data validation and serialization using Python type hints', 'Authentication', 'Template rendering', 'B', 'approved'),
('How are background tasks executed in FastAPI?', 'FastAPI', 'Background Tasks', 'medium', 'MCQ', 'Using threading.Thread only', 'Using BackgroundTasks and add_task() method', 'Using Celery only', 'FastAPI does not support background tasks', 'B', 'approved'),
('What is the purpose of APIRouter in FastAPI?', 'FastAPI', 'Routing', 'medium', 'MCQ', 'To create database connections', 'To organize and group routes into separate modules', 'To handle authentication only', 'To generate documentation', 'B', 'approved'),
('How does FastAPI handle async endpoints?', 'FastAPI', 'Async', 'hard', 'MCQ', 'FastAPI does not support async', 'By using async def for endpoint functions, FastAPI runs them in an async event loop', 'Async is handled by a separate thread pool always', 'Only synchronous code is supported', 'B', 'approved'),
('What is the difference between response_model and return type annotation in FastAPI?', 'FastAPI', 'Response', 'hard', 'MCQ', 'They are identical', 'response_model controls serialization and filtering of the response; return type annotation is for type checking only', 'response_model is deprecated', 'Return annotations auto-generate validation', 'B', 'approved'),
('How does FastAPI handle OAuth2 with JWT tokens?', 'FastAPI', 'Security', 'hard', 'MCQ', 'FastAPI does not support JWT', 'Using OAuth2PasswordBearer scheme, python-jose for encoding/decoding JWT, and Depends for protection', 'Using sessions only', 'By storing tokens in cookies automatically', 'B', 'approved');

-- ============================================================
-- DATA STRUCTURES QUESTIONS (10 questions: 3 easy, 4 medium, 3 hard)
-- ============================================================
INSERT INTO question_bank (question_text, skill_tag, topic, difficulty_level, question_type, option_a, option_b, option_c, option_d, correct_answer, validation_status) VALUES
('What data structure uses LIFO (Last In First Out)?', 'Data Structures', 'Stack', 'easy', 'MCQ', 'Queue', 'Stack', 'Array', 'Linked List', 'B', 'approved'),
('What data structure uses FIFO (First In First Out)?', 'Data Structures', 'Queue', 'easy', 'MCQ', 'Stack', 'Tree', 'Queue', 'Graph', 'C', 'approved'),
('What is the time complexity of accessing an element in an array by index?', 'Data Structures', 'Array', 'easy', 'MCQ', 'O(n)', 'O(log n)', 'O(1)', 'O(n^2)', 'C', 'approved'),
('What is a linked list?', 'Data Structures', 'Linked List', 'medium', 'MCQ', 'A list stored in a linked database', 'A linear data structure where each node contains data and a reference to the next node', 'A doubly indexed array', 'A fixed-size list', 'B', 'approved'),
('What is the difference between a Binary Tree and a Binary Search Tree (BST)?', 'Data Structures', 'Trees', 'medium', 'MCQ', 'They are the same', 'In a BST, left child < parent < right child; Binary Tree has no such constraint', 'BST allows duplicates; Binary Tree does not', 'Binary Tree is always balanced', 'B', 'approved'),
('What is a Hash Table?', 'Data Structures', 'Hashing', 'medium', 'MCQ', 'A sorted array', 'A data structure that maps keys to values using a hash function for O(1) average lookup', 'A tree-based structure', 'A type of queue', 'B', 'approved'),
('What is a heap data structure?', 'Data Structures', 'Heap', 'medium', 'MCQ', 'A special linked list', 'A complete binary tree where parent nodes satisfy heap property (min or max heap)', 'A hash table variant', 'An unordered array', 'B', 'approved'),
('What is the worst-case time complexity of searching in a BST?', 'Data Structures', 'Trees', 'hard', 'MCQ', 'O(1)', 'O(log n)', 'O(n)', 'O(n log n)', 'C', 'approved'),
('What is a self-balancing BST and name two examples?', 'Data Structures', 'Trees', 'hard', 'MCQ', 'A BST that sorts itself; e.g., QuickSort, MergeSort', 'A BST that maintains O(log n) height through rotations; e.g., AVL Tree, Red-Black Tree', 'A BST with doubly linked nodes; e.g., B+ Tree, 2-3 Tree', 'A BST that uses hashing; e.g., Hash Tree, Trie', 'B', 'approved'),
('What is the difference between DFS and BFS graph traversal?', 'Data Structures', 'Graphs', 'hard', 'MCQ', 'DFS uses a queue; BFS uses a stack', 'DFS explores as deep as possible using a stack; BFS explores level by level using a queue', 'They are the same algorithm', 'BFS is always faster than DFS', 'B', 'approved');

-- ============================================================
-- ALGORITHMS QUESTIONS (10 questions: 3 easy, 4 medium, 3 hard)
-- ============================================================
INSERT INTO question_bank (question_text, skill_tag, topic, difficulty_level, question_type, option_a, option_b, option_c, option_d, correct_answer, validation_status) VALUES
('What is the time complexity of Binary Search?', 'Algorithms', 'Searching', 'easy', 'MCQ', 'O(n)', 'O(log n)', 'O(n^2)', 'O(1)', 'B', 'approved'),
('What is Bubble Sort?', 'Algorithms', 'Sorting', 'easy', 'MCQ', 'Sorting by dividing array in half', 'Sorting by repeatedly swapping adjacent elements if they are in wrong order', 'Sorting by selecting minimum element', 'Sorting using a heap', 'B', 'approved'),
('What is the best-case time complexity of Bubble Sort?', 'Algorithms', 'Sorting', 'easy', 'MCQ', 'O(n^2)', 'O(n log n)', 'O(n)', 'O(1)', 'C', 'approved'),
('What is the time complexity of Merge Sort?', 'Algorithms', 'Sorting', 'medium', 'MCQ', 'O(n^2)', 'O(n log n)', 'O(n)', 'O(log n)', 'B', 'approved'),
('What is Dynamic Programming?', 'Algorithms', 'DP', 'medium', 'MCQ', 'A programming language paradigm', 'An optimization technique that solves problems by breaking them into overlapping subproblems and storing results', 'A graph traversal method', 'A sorting algorithm', 'B', 'approved'),
('What is a greedy algorithm?', 'Algorithms', 'Greedy', 'medium', 'MCQ', 'An algorithm that tries all possibilities', 'An algorithm that makes the locally optimal choice at each step hoping to find a global optimum', 'A recursive algorithm', 'An algorithm using dynamic programming', 'B', 'approved'),
('What is the difference between memoization and tabulation in DP?', 'Algorithms', 'DP', 'medium', 'MCQ', 'They are the same', 'Memoization is top-down (recursive + cache); tabulation is bottom-up (iterative)', 'Tabulation is always recursive', 'Memoization does not use cache', 'B', 'approved'),
('What is the time complexity of Quick Sort in the worst case?', 'Algorithms', 'Sorting', 'hard', 'MCQ', 'O(n log n)', 'O(n)', 'O(n^2)', 'O(log n)', 'C', 'approved'),
('Explain Dijkstra\'s algorithm and its time complexity.', 'Algorithms', 'Graph Algorithms', 'hard', 'MCQ', 'Finds shortest path in unweighted graph; O(n)', 'Finds shortest path in weighted graph with non-negative edges using a priority queue; O((V+E) log V)', 'Finds minimum spanning tree; O(E log V)', 'Finds longest path; O(V^2)', 'B', 'approved'),
('What is the difference between P and NP problems?', 'Algorithms', 'Complexity', 'hard', 'MCQ', 'No difference', 'P problems are solvable in polynomial time; NP problems can be verified in polynomial time but may not be solvable in polynomial time', 'NP problems are always unsolvable', 'P is for parallel algorithms', 'B', 'approved');

-- Verify count
SELECT COUNT(*) AS total_questions FROM question_bank;
SELECT skill_tag, difficulty_level, COUNT(*) AS count FROM question_bank GROUP BY skill_tag, difficulty_level ORDER BY skill_tag, difficulty_level;
