import {lazy} from "react";
import {TeamGate} from "./team/TeamGate";
import {useTeam} from "./team/api";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AudienceView } from "./views/AudienceView";
import { DeckStudioView } from "./views/DeckStudioView";
import { DirectorView } from "./views/DirectorView";
import { HubView } from "./views/HubView";
import { StageView } from "./views/StageView";

const LocalEditor=lazy(()=>import("./local/LocalEditor"));
const Workspace=lazy(()=>import("./team/Workspace"));
const TeamSettings=lazy(()=>import("./team/TeamSettings"));
const ResultsView=lazy(()=>import("./views/ResultsView"));
function Start(){
  return useTeam().teamMode?<Workspace/>:<HubView/>;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<TeamGate/>}>
        <Route path="/" element={<Start/>} />
        <Route path="/local" element={<LocalEditor/>} />
        <Route path="/admin" element={<TeamSettings/>} />
        <Route path="/agent" element={<TeamSettings/>} />
        <Route path="/demo" element={<Navigate to="/" replace/>} />
        <Route path="/studio" element={<DeckStudioView />} />
        <Route path="/studio/:deckId" element={<DeckStudioView />} />
        <Route path="/director/:deckId" element={<DirectorView />} />
        <Route path="/results/:deckId" element={<ResultsView />} />
        </Route>
        <Route path="/stage/:deckId" element={<StageView />} />
        <Route path="/join/:deckId" element={<AudienceView />} />
        <Route path="/stage" element={<Navigate to="/studio" replace />} />
        <Route path="/director" element={<Navigate to="/studio" replace />} />
        <Route path="/join" element={<Navigate to="/studio" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
