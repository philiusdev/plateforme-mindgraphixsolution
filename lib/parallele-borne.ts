/** Execute des operations asynchrones par lots sans depasser la concurrence indiquee. */
export async function appliquerParLots<T, R>(
  elements: readonly T[],
  limite: number,
  operation: (element: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  if (!Number.isInteger(limite) || limite < 1) {
    throw new RangeError("La limite de concurrence doit etre un entier positif.");
  }
  const resultats: PromiseSettledResult<R>[] = [];
  for (let debut = 0; debut < elements.length; debut += limite) {
    const lot = elements.slice(debut, debut + limite);
    resultats.push(...await Promise.allSettled(lot.map(operation)));
  }
  return resultats;
}
