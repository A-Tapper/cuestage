import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AudienceView } from "./views/AudienceView";
import { DeckStudioView } from "./views/DeckStudioView";
import { DirectorView } from "./views/DirectorView";
import { HubView } from "./views/HubView";
import { SpeakerRemoteView } from "./views/SpeakerRemoteView";
import { SpeakerStudio } from "./views/SpeakerStudio";
import { StageView } from "./views/StageView";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HubView />} />
        <Route path="/studio" element={<DeckStudioView />} />
        <Route path="/studio/:deckId" element={<DeckStudioView />} />
        <Route path="/stage" element={<StageView />} />
        <Route path="/stage/:deckId" element={<StageView />} />
        <Route path="/director" element={<DirectorView />} />
        <Route path="/director/:deckId" element={<DirectorView />} />
        <Route path="/speaker/:token" element={<SpeakerRemoteView />} />
        <Route path="/speaker/:token/studio" element={<SpeakerStudio />} />
        <Route path="/join" element={<AudienceView />} />
        <Route path="/join/:deckId" element={<AudienceView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
