import json
import os

def json_escape(obj):
    # Escape quotes for MySQL JSON block
    return json.dumps(obj).replace("'", "''")

def create_insert(q):
    return f"""('{q["title"]}', '{q["description"].replace("'", "''")}', '{q["difficulty"]}', 
'{q.get("input_format", "").replace("'", "''")}', '{q.get("output_format", "").replace("'", "''")}', 
'{q.get("constraints", "").replace("'", "''")}', '{q.get("sample_input", "").replace("'", "''")}', 
'{q.get("sample_output", "").replace("'", "''")}', '{json_escape(q["hidden_test_cases"])}', {q.get("time_limit", 1.0)})"""

questions = []

# --- 10 EASY QUESTIONS ---
questions.append({
    "title": "API Rate Limiter Log Analysis",
    "description": "Given an array of strings representing timestamps of API requests (in minutes format 'HH:MM'), determine if a given user exceeded the rate limit. A user is rate-limited if they make more than K requests in any 60-minute trailing window.",
    "difficulty": "easy",
    "input_format": "Line 1: K (integer limit)\\nLine 2: N (number of logs)\\nLine 3...N+2: Timestamps 'HH:MM'",
    "output_format": "'True' if rate limit exceeded, else 'False'",
    "constraints": "1 <= K <= 100\\n1 <= N <= 1440",
    "sample_input": "3\\n6\\n10:00\\n10:15\\n10:30\\n10:45\\n11:00\\n11:30",
    "sample_output": "True",
    "hidden_test_cases": [
        {"input": "3\n6\n10:00\n10:15\n10:30\n10:45\n11:00\n11:30", "expected_output": "True"},
        {"input": "5\n4\n01:00\n02:00\n03:00\n04:00", "expected_output": "False"},
        {"input": "1\n2\n23:50\n00:10", "expected_output": "True"}, # Cross day simulation logic test
        {"input": "10\n1\n12:00", "expected_output": "False"},
        {"input": "2\n3\n10:00\n10:59\n11:00", "expected_output": "True"}
    ],
    "time_limit": 1.0
})

questions.append({
    "title": "Valid Log Sequences",
    "description": "You are processing system logs. You get an array containing 'LOGIN' and 'LOGOUT'. A sequence is valid if every LOGOUT has a matching preceding LOGIN, and the final state has no leftover LOGINs.",
    "difficulty": "easy",
    "input_format": "Space-separated string of 'LOGIN' and 'LOGOUT'",
    "output_format": "'VALID' or 'INVALID'",
    "constraints": "Array length up to 10^5",
    "sample_input": "LOGIN LOGIN LOGOUT LOGOUT",
    "sample_output": "VALID",
    "hidden_test_cases": [
        {"input": "LOGIN LOGIN LOGOUT LOGOUT", "expected_output": "VALID"},
        {"input": "LOGIN LOGOUT LOGOUT", "expected_output": "INVALID"},
        {"input": "LOGOUT", "expected_output": "INVALID"},
        {"input": "LOGIN LOGIN", "expected_output": "INVALID"},
        {"input": "LOGIN LOGOUT LOGIN LOGOUT", "expected_output": "VALID"}
    ],
    "time_limit": 1.0
})

questions.append({
    "title": "Stock Best Time to Trade",
    "description": "Given an array of stock prices over N days, find the maximum profit you can make by buying on one day and selling on a future day.",
    "difficulty": "easy",
    "input_format": "Line 1: N components representing days.\\nLine 2: Space separated prices.",
    "output_format": "Integer representing max profit.",
    "constraints": "1 <= N <= 10^5, 0 <= Prices <= 10^4",
    "sample_input": "6\n7 1 5 3 6 4",
    "sample_output": "5",
    "hidden_test_cases": [
        {"input": "6\n7 1 5 3 6 4", "expected_output": "5"},
        {"input": "5\n7 6 4 3 1", "expected_output": "0"},
        {"input": "1\n10", "expected_output": "0"},
        {"input": "2\n1 100", "expected_output": "99"},
        {"input": "10\n1 2 3 4 5 6 7 8 9 10", "expected_output": "9"}
    ]
})

questions.append({
    "title": "Detecting Configuration Anagrams",
    "description": "Given two configuration strings, determine if they are anagrams containing the exact same characters in any order.",
    "difficulty": "easy",
    "input_format": "Two lines containing the two strings.",
    "output_format": "'True' or 'False'",
    "constraints": "Characters can be any ASCII. Length 1 to 10^5.",
    "sample_input": "config_db\ndb_config",
    "sample_output": "True",
    "hidden_test_cases": [
        {"input": "config_db\ndb_config", "expected_output": "True"},
        {"input": "abc\ndef", "expected_output": "False"},
        {"input": "a\na", "expected_output": "True"},
        {"input": "aabb\nbaba", "expected_output": "True"},
        {"input": "abcd\nabcde", "expected_output": "False"}
    ]
})

questions.append({
    "title": "Missing Server Node ID",
    "description": "An array contains n distinct IDs from 0 to n. Find the single ID that is missing from the array, indicating a downed node.",
    "difficulty": "easy",
    "input_format": "Line 1: Array of comma-separated integers.",
    "output_format": "Integer denoting missing ID.",
    "constraints": "1 <= n <= 10^4, O(n) requirement.",
    "sample_input": "3,0,1",
    "sample_output": "2",
    "hidden_test_cases": [
        {"input": "3,0,1", "expected_output": "2"},
        {"input": "0,1", "expected_output": "2"},
        {"input": "9,6,4,2,3,5,7,0,1", "expected_output": "8"},
        {"input": "0", "expected_output": "1"},
        {"input": "1", "expected_output": "0"}
    ]
})

questions.append({
    "title": "Network Packet Intersection",
    "description": "Given two arrays representing incoming packet IDs to two different load balancers, return an array of their intersection. Each element in the result must be unique.",
    "difficulty": "easy",
    "input_format": "Line 1: Comma separated first array.\\nLine 2: Comma separated second array.",
    "output_format": "Comma separated intersection, sorted.",
    "constraints": "0 <= IDs <= 10^9, Arrays up to 1000 items.",
    "sample_input": "1,2,2,1\n2,2",
    "sample_output": "2",
    "hidden_test_cases": [
        {"input": "1,2,2,1\n2,2", "expected_output": "2"},
        {"input": "4,9,5\n9,4,9,8,4", "expected_output": "4,9"},
        {"input": "1,2,3\n4,5,6", "expected_output": ""},
        {"input": "1,1,1\n1,1,1", "expected_output": "1"},
        {"input": "1000000000\n1000000000", "expected_output": "1000000000"}
    ]
})

questions.append({
    "title": "Count Online Users",
    "description": "You are given an array of integers `users` where each integer is 1 (online) or 0 (offline). Find the maximum number of consecutive online users (1s).",
    "difficulty": "easy",
    "input_format": "Comma separated string of 1s and 0s.",
    "output_format": "Integer length.",
    "constraints": "Array length up to 10^5.",
    "sample_input": "1,1,0,1,1,1",
    "sample_output": "3",
    "hidden_test_cases": [
        {"input": "1,1,0,1,1,1", "expected_output": "3"},
        {"input": "1,0,1,1,0,1", "expected_output": "2"},
        {"input": "0,0,0", "expected_output": "0"},
        {"input": "1,1,1,1", "expected_output": "4"},
        {"input": "0,1,0,1,0", "expected_output": "1"}
    ]
})

questions.append({
    "title": "Two Sum Optimization",
    "description": "Given an array of server capacities and a target traffic load, find the indices of the two servers that together match exactly the target capacity.",
    "difficulty": "easy",
    "input_format": "Line 1: space separated integers (servers)\\nLine 2: integer target",
    "output_format": "Two space separated indices sorted.",
    "constraints": "2 <= servers length <= 10^4",
    "sample_input": "2 7 11 15\n9",
    "sample_output": "0 1",
    "hidden_test_cases": [
        {"input": "2 7 11 15\n9", "expected_output": "0 1"},
        {"input": "3 2 4\n6", "expected_output": "1 2"},
        {"input": "3 3\n6", "expected_output": "0 1"},
        {"input": "-1 -2 -3 -4 -5\n-8", "expected_output": "2 4"},
        {"input": "1000000 50 200 400\n1000050", "expected_output": "0 1"}
    ]
})

questions.append({
    "title": "Reverse Data Stream",
    "description": "Given a string of incoming byte streams, reverse the string completely. Must be done efficiently without excessive memory overhead.",
    "difficulty": "easy",
    "input_format": "String of characters",
    "output_format": "Reversed string",
    "constraints": "Length up to 10^5",
    "sample_input": "hello",
    "sample_output": "olleh",
    "hidden_test_cases": [
        {"input": "hello", "expected_output": "olleh"},
        {"input": "a", "expected_output": "a"},
        {"input": "", "expected_output": ""},
        {"input": "123456789", "expected_output": "987654321"},
        {"input": "racecar", "expected_output": "racecar"}
    ]
})

questions.append({
    "title": "Server Version Control",
    "description": "You have n versions [1, 2, ..., n] and you want to find out the first bad one. You can use a helper method `isBadVersion(version)` which returns a boolean. Optimize to minimize API calls (simulated by O(log n) expected).",
    "difficulty": "easy",
    "input_format": "Line 1: N (total versions)\\nLine 2: First bad version (simulate api)",
    "output_format": "Integer (the first bad version)",
    "constraints": "1 <= bad <= n <= 2^31 - 1",
    "sample_input": "5\n4",
    "sample_output": "4",
    "hidden_test_cases": [
        {"input": "5\n4", "expected_output": "4"},
        {"input": "1\n1", "expected_output": "1"},
        {"input": "2147483647\n2147483647", "expected_output": "2147483647"},
        {"input": "100\n10", "expected_output": "10"},
        {"input": "2\n1", "expected_output": "1"}
    ]
})

# --- Write to SQL file ---
with open(os.path.join(os.path.dirname(__file__), "seed_coding_questions_1.sql"), "w") as f:
    f.write("USE examdatabase;\n\nINSERT INTO coding_questions (title, description, difficulty, input_format, output_format, constraints, sample_input, sample_output, hidden_test_cases, time_limit) VALUES\n")
    
    values = []
    for q in questions:
        values.append(create_insert(q))
        
    f.write(",\n".join(values) + ";")
