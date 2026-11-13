with open('src/pages/tasks.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i in range(240, min(310, len(lines))):
    print(f"{i+1}: {lines[i]}", end='')
