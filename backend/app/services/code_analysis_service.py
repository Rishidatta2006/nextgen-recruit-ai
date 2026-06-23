import ast
import re

def count_functions(node):
    return sum(isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) for n in ast.walk(node))

def get_cyclomatic_complexity(node):
    complexity = 1
    for child in ast.walk(node):
        if isinstance(child, (ast.If, ast.IfExp, ast.For, ast.While, ast.AsyncFor, ast.ExceptHandler, ast.With, ast.AsyncWith)):
            complexity += 1
        elif isinstance(child, ast.BoolOp):
            if isinstance(child.op, ast.And) or isinstance(child.op, ast.Or):
                complexity += len(child.values) - 1
    return complexity

def analyze_code_structure(code: str, language: str) -> dict:
    """
    Analyzes code to determine a Code Quality Score out of 100.
    For Python, it uses AST. For other languages, it uses regex heuristics.
    """
    if language.lower() == "python":
        try:
            tree = ast.parse(code)
            functions_classes = count_functions(tree)
            complexity = get_cyclomatic_complexity(tree)
            
            # Simple docstring check for module or first defined function/class
            has_docstring = ast.get_docstring(tree) is not None
            if not has_docstring and functions_classes > 0:
                for node in ast.walk(tree):
                    if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
                        if ast.get_docstring(node):
                            has_docstring = True
                            break

            # Scoring Logic (Max 100)
            # Base logic: Good code is modular (has functions/classes) and manageable complexity
            # Modularity: Up to +30 pts
            modularity_score = min(functions_classes * 10, 30) if functions_classes > 0 else 0
            
            # Complexity: Ideal complexity per function is < 10. We check total. 
            # Subtractive penalty for high overall complexity relative to length
            # A completely flat script of high complexity is penalized more.
            complexity_penalty = 0
            if complexity > 15:
                complexity_penalty = min((complexity - 15) * 2, 40)
                
            # Readability (docstrings, comments): max 20 pts
            comments_lines = len(re.findall(r'#.*', code))
            readability_score = 10 if has_docstring else 0
            readability_score += min(comments_lines * 2, 10)
            
            # Code structure bounds: lines of code
            loc = len([line for line in code.split('\\n') if line.strip()])
            structure_score = 50 # Base structure score
            
            final_score = structure_score + modularity_score + readability_score - complexity_penalty
            
            # Sanity bound
            final_score = max(0, min(100, final_score))
            
            return {
                "quality_score": float(final_score),
                "complexity": complexity,
                "modularity_count": functions_classes,
                "has_docstring": has_docstring
            }
        except SyntaxError:
            # If code fails to parse, assign low quality score automatically
            return {
                "quality_score": 10.0,
                "complexity": 0,
                "modularity_count": 0,
                "has_docstring": False
            }
            
    else:
        # Heuristics for non-Python languages
        loc = len([line for line in code.split('\\n') if line.strip()])
        # Comments heuristics block
        comment_matches = len(re.findall(r'(//.*|/\\*.*?\\*/)', code, re.DOTALL))
        functions_count = len(re.findall(r'(def |function |class |\s(?:public|private|protected)\s|void\s|int\s|String\s)', code))
        
        modularity_score = min(functions_count * 10, 30)
        readability_score = min(comment_matches * 5, 20)
        
        # very simple complexity (counting ifs/loops)
        complexity_keywords = len(re.findall(r'(if |for |while |switch |case |catch )', code))
        complexity_penalty = 0
        if complexity_keywords > 20:
             complexity_penalty = min((complexity_keywords - 20) * 2, 40)
             
        final_score = 50 + modularity_score + readability_score - complexity_penalty
        final_score = max(0, min(100, final_score))
        
        return {
            "quality_score": float(final_score),
            "complexity": complexity_keywords,
            "modularity_count": functions_count,
            "has_docstring": comment_matches > 0
        }
