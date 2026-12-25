/** Reads a stream of text line by line. A line can arrive in pieces, and a piece can hold many lines. */
export async function readLines(body: ReadableStream<Uint8Array>, take: (line: string) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split("\n");
    rest = lines.pop() as string;
    for (const line of lines) if (line) take(line);
    if (done) return void (rest && take(rest));
  }
}
