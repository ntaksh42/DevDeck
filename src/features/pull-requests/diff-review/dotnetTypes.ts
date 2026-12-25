// Source text alone cannot tell which namespace a name comes from, so the common
// .NET types are listed by name. A type declared in the repository still wins.
const NAMES = new Set((
  "Action Activator AppDomain Application Array ArraySegment AsyncCallback Attribute BackgroundWorker " +
  "BinaryReader BinaryWriter BitConverter Bitmap Boolean Brush Brushes Buffer Button Byte CancellationToken " +
  "CancellationTokenSource Char CheckBox Color ComboBox ConcurrentBag ConcurrentDictionary ConcurrentQueue " +
  "Console ContextMenuStrip Control Convert Cursor Cursors DataColumn DataGridView DataRow DataSet DataTable " +
  "DateOnly DateTime DateTimeOffset Debug Decimal Delegate Dictionary Directory DirectoryInfo Double " +
  "Encoding Enum Enumerable Environment EventHandler File FileInfo FileMode FileStream FileSystemWatcher " +
  "FlowLayoutPanel Font Form Func GC Graphics GroupBox Guid HashSet HttpClient HttpRequestMessage " +
  "HttpResponseMessage ICollection IComparable IComparer IDictionary IDisposable IAsyncDisposable " +
  "IEnumerable IEnumerator IEquatable IList IntPtr IProgress IQueryable IReadOnlyCollection " +
  "IReadOnlyDictionary IReadOnlyList Image Int16 Int32 Int64 Interlocked JsonSerializer Label Lazy " +
  "LinkedList List ListBox ListView Lock Marshal Math MemoryStream MenuStrip MessageBox Monitor Mutex " +
  "NotifyIcon Nullable Object ObservableCollection OpenFileDialog Panel Parallel Path Pen Pens PictureBox " +
  "Point Predicate Process ProcessStartInfo Progress ProgressBar Queue RadioButton Random " +
  "ReadOnlyCollection ReadOnlySpan Rectangle Regex RichTextBox SaveFileDialog SemaphoreSlim Size " +
  "SortedDictionary SortedList SortedSet Span SplitContainer Stack Stopwatch Stream StreamReader " +
  "StreamWriter String StringBuilder StringComparer StringComparison StringReader StringWriter " +
  "SynchronizationContext TabControl TabPage Task TextBox TextReader TextWriter Thread ThreadPool Timeout " +
  "TimeOnly TimeSpan Timer ToolStrip ToolStripMenuItem ToolTip TreeView Tuple Type UInt32 UInt64 Uri " +
  "UserControl ValueTask ValueTuple Version WeakReference XDocument XElement XmlDocument"
).split(" "));

/** Exceptions, event args and attributes are framework noise even when not listed. */
export const isDotnetType = (name: string) => NAMES.has(name) || /(Exception|EventArgs|EventHandler|Attribute)$/.test(name);
