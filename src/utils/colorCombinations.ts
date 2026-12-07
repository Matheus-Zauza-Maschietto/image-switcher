export const MAX_COMBINATIONS = 500;

export function collectColorCombinations(choices: readonly string[][]): string[][] {
  const combinations: string[][] = [];
  const combination: string[] = [];
  const usedColors = new Set<string>();

  function visit(index: number) {
    if (index === choices.length) {
      combinations.push([...combination]);
      return;
    }

    for (const color of choices[index]) {
      if (usedColors.has(color)) continue;

      usedColors.add(color);
      combination.push(color);
      visit(index + 1);
      combination.pop();
      usedColors.delete(color);

      // One extra result tells the interface whether the limit was exceeded.
      if (combinations.length > MAX_COMBINATIONS) break;
    }
  }

  if (choices.length > 0) visit(0);
  return combinations;
}
