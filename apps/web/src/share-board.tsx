import {PageIcon} from "./PageIcon";
import { createRoot } from "react-dom/client";
import { tr } from "./i18n";
import BoardCanvas from "./BoardCanvas";
const data = JSON.parse(document.getElementById("payload")!.textContent!);
createRoot(document.getElementById("board")!).render(
  <div className="wb">
    <div className="wb-line">
      <b>Luma · {tr("公开工作台")}</b>
      <button onClick={() => navigator.clipboard.writeText(location.href)}>
        {tr("复制链接")}
      </button>
    </div>
    <h1><PageIcon value={data.icon} size={30}/>{data.title}</h1>
    <BoardCanvas {...data} />
  </div>,
);
