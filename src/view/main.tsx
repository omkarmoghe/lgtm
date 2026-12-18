import { render } from "preact";
import "./core/rpc";
import "./style.css";

function App() {
  return (
    <main class="app">
      <h1>Hello, PR Dashboard</h1>
    </main>
  );
}

render(<App />, document.getElementById("app")!);
