with open('src/pages/tasks.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for idx, line in enumerate(lines):
    if 'function TaskItem(' in line or 'function TaskRow(' in line or 'const TaskItem' in line:
        print(f"Task component found at line {idx+1}: {line.strip()}")
        for sub in range(idx, min(idx + 50, len(lines))):
            print(f"{sub+1}: {lines[sub]}", end='')
        break
