
import { useEffect, useState, useCallback } from "react";
import { supabase } from "./supabase";
import "./App.css";

const games = [
  { id: "imposter", name: "Imposter", icon: "🕵️", min: 2 },
  { id: "truth_or_dare", name: "Truth or Dare", icon: "🔥", min: 2 },
  { id: "would_you_rather", name: "Would You Rather", icon: "🤔", min: 2 },
  { id: "mafia", name: "Mafia", icon: "🌙", min: 3 },
];

const MAX_PLAYERS = 20;

export default function App() {
  const [session, setSession] = useState(null);
  const [page, setPage] = useState("home");
  const [name, setName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [selectedGame, setSelectedGame] = useState("imposter");

  const [roomId, setRoomId] = useState(null);
  const [myPlayerId, setMyPlayerId] = useState(null);
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [gameState, setGameState] = useState(null);

  const [myRole, setMyRole] = useState(null);
  const [clue, setClue] = useState(null);
  const [gameData, setGameData] = useState(null);

  const [actionText, setActionText] = useState("");
  const [selectedTarget, setSelectedTarget] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const currentGame = games.find(g => g.id === room?.game_type);
  const isHost = players.some(p => p.id === myPlayerId && p.is_host);
  const myPlayer = players.find(p => p.id === myPlayerId);
  const alivePlayers = players.filter(p => p.is_alive !== false);

  async function call(fn, args = {}) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw error;
    return data;
  }

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const { data } = await supabase.auth.getSession();
        let current = data.session;

        if (!current) {
          const result = await supabase.auth.signInAnonymously();
          if (result.error) throw result.error;
          current = result.data.session;
        }

        if (active) setSession(current);
      } catch (e) {
        if (active) setMessage(e.message);
      }
    }

    init();

    return () => {
      active = false;
    };
  }, []);

  const refreshRoom = useCallback(async () => {
    if (!roomId) return;

    try {
      const data = await call("get_room_snapshot", {
        p_room_id: roomId,
      });

      setRoom(data?.room || null);
      setPlayers(data?.players || []);
      setGameState(data?.game_state || null);
    } catch (e) {
      setMessage(e.message);
    }
  }, [roomId]);

  const refreshGame = useCallback(async () => {
    if (!roomId || !room) return;

    try {
      let data = null;

      if (room.game_type === "imposter") {
        data = await call("get_imposter_round_guesses", {
          p_room_id: roomId,
        });
      } else if (room.game_type === "truth_or_dare") {
        data = await call("get_truth_or_dare_state", {
          p_room_id: roomId,
        });
      } else if (room.game_type === "would_you_rather") {
        data = await call("get_wyr_state", {
          p_room_id: roomId,
        });
      } else if (room.game_type === "mafia") {
        data = await call("get_mafia_state", {
          p_room_id: roomId,
        });
      }

      setGameData(data);
    } catch (e) {
      setMessage(e.message);
    }
  }, [roomId, room]);

  useEffect(() => {
    if (!roomId) return;

    refreshRoom();
    const timer = setInterval(refreshRoom, 2500);

    return () => clearInterval(timer);
  }, [roomId, refreshRoom]);

  useEffect(() => {
    if (!roomId || page !== "game") return;

    refreshGame();
    const timer = setInterval(refreshGame, 2500);

    return () => clearInterval(timer);
  }, [roomId, page, refreshGame]);

  async function enterRoom(data) {
    if (!data?.room_id || !data?.player_id) {
      throw new Error("Room or player ID was not returned.");
    }

    setMyPlayerId(data.player_id);
    setRoomId(data.room_id);
    setPage("lobby");
    setMessage("");
  }

  async function createRoom() {
    if (!name.trim()) return setMessage("Enter your name.");
    if (!session) return setMessage("Connecting. Try again.");

    setLoading(true);
    setMessage("");

    try {
      const data = await call("create_room", {
        p_game_type: selectedGame,
        p_player_name: name.trim(),
      });

      await enterRoom(data);
    } catch (e) {
      setMessage(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function joinRoom() {
    if (!name.trim() || !roomCode.trim()) {
      return setMessage("Enter your name and room code.");
    }

    if (!session) return setMessage("Connecting. Try again.");

    setLoading(true);
    setMessage("");

    try {
      const data = await call("join_room", {
        p_room_code: roomCode.trim().toUpperCase(),
        p_player_name: name.trim(),
      });

      await enterRoom(data);
    } catch (e) {
      setMessage(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function toggleReady(ready) {
    try {
      await call("set_player_ready", {
        p_room_id: roomId,
        p_ready: ready,
      });

      await refreshRoom();
    } catch (e) {
      setMessage(e.message);
    }
  }

  async function startGame() {
    setBusy(true);
    setMessage("");

    try {
      await call("start_game", {
        p_room_id: roomId,
      });

      if (room?.game_type === "imposter") {
        await call("setup_imposter_word", {
          p_room_id: roomId,
        });
      }

      if (room?.game_type === "would_you_rather") {
        await call("start_wyr_round", {
          p_room_id: roomId,
        });
      }

      await refreshRoom();
      setPage("game");
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function revealRole() {
    try {
      const fn = room?.game_type === "imposter"
        ? "get_all_imposter_roles"
        : "get_my_role";

      const data = await call(fn, {
        p_room_id: roomId,
      });

      setMyRole(data);
    } catch (e) {
      setMessage(e.message);
    }
  }

  async function loadClue() {
    try {
      const data = await call("get_imposter_clue", {
        p_room_id: roomId,
      });

      setClue(data);
    } catch (e) {
      setMessage(e.message);
    }
  }

  async function runAction(fn, args) {
    setBusy(true);
    setMessage("");

    try {
      const data = await call(fn, args);

      setActionText("");
      await refreshRoom();
      await refreshGame();

      return data;
    } catch (e) {
      setMessage(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function submitImposterGuess() {
    if (!actionText.trim()) return;

    const data = await runAction("submit_imposter_guess", {
      p_room_id: roomId,
      p_guess: actionText.trim(),
    });

    if (data) {
      setMessage(
        data.round_completed
          ? `Round ${data.rounds_completed} of 5 completed!`
          : `Guess saved: ${data.players_submitted}/${data.players_required} submitted.`
      );

      await refreshGame();
    }
  }

  async function chooseTD(type) {
    await runAction("choose_truth_or_dare", {
      p_room_id: roomId,
      p_choice: type,
    });
  }

  async function submitTDResponse() {
    if (!actionText.trim()) return;

    await runAction("submit_truth_or_dare_response", {
      p_room_id: roomId,
      p_response: actionText.trim(),
    });
  }

  async function submitWYR(answer) {
    const data = await runAction("submit_wyr_answer", {
      p_room_id: roomId,
      p_answer: answer,
    });

    if (data) {
      await refreshGame();

      setMessage(
        data.round_completed
          ? data.game_finished
            ? "All 10 rounds completed!"
            : "Everyone answered! Their answers are visible below."
          : `${data.players_answered}/${data.players_required} players answered.`
      );
    }
  }

  async function sendDiscussion() {
    if (!actionText.trim()) return;

    await runAction("send_mafia_discussion", {
      p_room_id: roomId,
      p_message: actionText.trim(),
    });
  }

  async function submitMafiaVote() {
    if (!selectedTarget) return;

    await runAction("submit_mafia_vote", {
      p_room_id: roomId,
      p_target_id: selectedTarget,
    });
  }

  async function submitMafiaNightAction() {
    if (!selectedTarget) return;

    const data = await runAction("submit_mafia_night_action", {
      p_room_id: roomId,
      p_target_id: selectedTarget,
    });

    if (data?.investigated_role) {
      setMessage(`Investigation result: ${data.investigated_role}`);
    }
  }

  function leaveRoom() {
    setRoomId(null);
    setMyPlayerId(null);
    setRoom(null);
    setPlayers([]);
    setGameState(null);
    setGameData(null);
    setMyRole(null);
    setClue(null);
    setSelectedTarget("");
    setActionText("");
    setMessage("");
    setPage("home");
  }

  const roomPlayers = players.map(p => ({
    ...p,
    displayName: p.player_name || p.name || "Player",
  }));

  const wyrQuestions = Array.isArray(gameData?.questions)
    ? gameData.questions
    : [];

  const currentWYRQuestion = wyrQuestions[wyrQuestions.length - 1];

  const completedWYRQuestions = wyrQuestions.filter(
    q => q.completed === true
  );

  return (
    <main className="app">
      <header className="navbar">
        <button className="brand" onClick={() => setPage("home")}>
          <span className="brand-icon">✦</span> COUSINVERSE
        </button>
        <span className="online-label">Multiplayer fun</span>
      </header>

      {page === "home" && (
        <section className="hero">
          <div className="hero-badge">✦ YOUR PRIVATE GAME NIGHT ✦</div>
          <h1>Good friends.<br /><span>Wild games.</span></h1>
          <p>Bring everyone together. Create a room, invite your people, and play.</p>

          <div className="home-panel">
            <label>Your nickname</label>
            <input
              value={name}
              maxLength={20}
              onChange={e => setName(e.target.value)}
              placeholder="Enter your name"
            />

            <label>Choose your game</label>
            <div className="game-grid">
              {games.map(g => (
                <button
                  key={g.id}
                  className={`game-card ${selectedGame === g.id ? "selected" : ""}`}
                  onClick={() => setSelectedGame(g.id)}
                >
                  <span className="game-icon">{g.icon}</span>
                  <strong>{g.name}</strong>
                  <small>{g.min}+ players</small>
                </button>
              ))}
            </div>

            <button
              className="primary-btn"
              disabled={loading || !session}
              onClick={createRoom}
            >
              {loading ? "Creating..." : "Create a room →"}
            </button>

            <div className="or-divider"><span>OR JOIN A ROOM</span></div>

            <input
              value={roomCode}
              maxLength={8}
              onChange={e => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Enter room code"
            />

            <button
              className="secondary-btn"
              disabled={loading || !session}
              onClick={joinRoom}
            >
              Join room
            </button>
          </div>

          {message && <p className="message">{message}</p>}
        </section>
      )}

      {page === "lobby" && (
        <section className="content-page">
          <button className="back-btn" onClick={leaveRoom}>
            ← Leave room
          </button>

          <div className="room-heading">
            <span className="game-icon large">{currentGame?.icon || "🎮"}</span>
            <p>YOUR GAME ROOM</p>
            <h1>{room?.room_code || "Loading..."}</h1>

            <button
              className="copy-btn"
              onClick={() => {
                navigator.clipboard.writeText(room?.room_code || "");
                setMessage("Room code copied!");
              }}
            >
              Copy room code
            </button>
          </div>

          <div className="content-card">
            <div className="section-heading">
              <h2>Players</h2>
              <span>{players.length}/{room?.max_players || MAX_PLAYERS}</span>
            </div>

            <div className="player-list">
              {roomPlayers.map((p, i) => (
                <div className="player-row" key={p.id}>
                  <span className="avatar">
                    {["🌸", "🦋", "🐻", "🐸", "🐼"][i % 5]}
                  </span>
                  <strong>{p.displayName}</strong>
                  {p.is_host && <span className="host-tag">HOST</span>}
                  {p.is_ready && <span className="ready-tag">READY</span>}
                </div>
              ))}
            </div>

            {room?.status === "waiting" && (
              <>
                <button
                  className="secondary-btn"
                  onClick={() => toggleReady(true)}
                >
                  I'm ready ✓
                </button>

                {isHost && (
                  <button
                    className="primary-btn"
                    disabled={busy || players.length < (currentGame?.min || 2)}
                    onClick={startGame}
                  >
                    {busy ? "Starting..." : "Start game →"}
                  </button>
                )}
              </>
            )}

            {room?.status === "playing" && (
              <button
                className="primary-btn"
                onClick={() => setPage("game")}
              >
                Enter game →
              </button>
            )}

            <p className="hint">
              Minimum {currentGame?.min || 2} players. Maximum 20.
            </p>
          </div>

          {message && <p className="message">{message}</p>}
        </section>
      )}

      {page === "game" && (
        <section className="content-page">
          <button className="back-btn" onClick={() => setPage("lobby")}>
            ← Back to room
          </button>

          <div className="game-header">
            <span className="game-icon large">{currentGame?.icon || "🎮"}</span>
            <p>NOW PLAYING</p>
            <h1>{currentGame?.name}</h1>
          </div>

          <div className="content-card">
            {room?.game_type === "imposter" && (
              <>
                <h2>Everyone's Roles</h2>

                <button
                  className="secondary-btn"
                  onClick={revealRole}
                  disabled={(gameState?.game_data?.imposter_rounds ?? 0) < 5}
                >
                  Reveal everyone's roles
                </button>

                {myRole?.roles && (
                  <div className="role-list">
                    {myRole.roles.map((player, index) => (
                      <div className="player-row" key={index}>
                        <strong>{player.player_name}</strong>
                        <span>{player.role}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="divider" />
                <h2>Imposter round</h2>

                <button className="secondary-btn" onClick={loadClue}>
                  Show my clue
                </button>

                {clue && (
                  <p className="hint">
                    {clue.is_imposter
                      ? "You are the Imposter. No clue for you!"
                      : clue.clue}
                  </p>
                )}

                <p className="hint">
                  Completed rounds: {gameState?.game_data?.imposter_rounds ?? 0}/5
                </p>

                <input
                  value={actionText}
                  onChange={e => setActionText(e.target.value)}
                  placeholder="Enter your guess"
                  disabled={(gameState?.game_data?.imposter_rounds ?? 0) >= 5}
                />

                <button
                  className="primary-btn"
                  disabled={
                    busy ||
                    !actionText.trim() ||
                    (gameState?.game_data?.imposter_rounds ?? 0) >= 5
                  }
                  onClick={submitImposterGuess}
                >
                  Submit guess
                </button>

                <div className="divider" />
                <h2>Round guesses</h2>

                {gameData?.round_completed ? (
                  <>
                    <p className="hint">
                      Round {gameData.round_number} — everyone's guesses are revealed!
                    </p>

                    {(gameData.guesses || []).map((g, i) => (
                      <div className="player-row" key={i}>
                        <strong>{g.player_name}</strong>
                        <span>{g.guess}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="hint">
                    Guesses will appear here after everyone submits.
                  </p>
                )}
              </>
            )}

            {room?.game_type === "truth_or_dare" && (
              <>
                <h2>Truth or Dare</h2>

                <p className="hint">
                  Current turn: {gameData?.current_turn?.player_name || "Waiting"}
                </p>

                <button
                  className="primary-btn"
                  disabled={busy}
                  onClick={() => chooseTD("truth")}
                >
                  💬 Truth
                </button>

                <button
                  className="secondary-btn"
                  disabled={busy}
                  onClick={() => chooseTD("dare")}
                >
                  🔥 Dare
                </button>

                {gameData?.current_turn?.prompt && (
                  <p className="role-box">{gameData.current_turn.prompt}</p>
                )}

                <input
                  value={actionText}
                  onChange={e => setActionText(e.target.value)}
                  placeholder="Your response"
                />

                <button
                  className="primary-btn"
                  disabled={busy || !actionText.trim()}
                  onClick={submitTDResponse}
                >
                  Submit response
                </button>

                <h3>Turn history</h3>
                {(gameData?.history || gameData?.turns || []).map((t, i) => (
                  <p key={i} className="action-row">
                    {t.player_name}: {t.choice} — {t.response || "Waiting"}
                  </p>
                ))}
              </>
            )}

            {room?.game_type === "would_you_rather" && (
              <>
                <h2>Would You Rather?</h2>

                {currentWYRQuestion && !currentWYRQuestion.completed ? (
                  <>
                    <p className="hint">
                      Round {currentWYRQuestion.round}/10
                    </p>

                    <div className="role-box">
                      {currentWYRQuestion.question}
                    </div>

                    <button
                      className="primary-btn"
                      disabled={busy}
                      onClick={() => submitWYR("A")}
                    >
                      A — {currentWYRQuestion.option_a}
                    </button>

                    <button
                      className="secondary-btn"
                      disabled={busy}
                      onClick={() => submitWYR("B")}
                    >
                      B — {currentWYRQuestion.option_b}
                    </button>

                    <p className="hint">
                      {currentWYRQuestion.answer_count}/
                      {currentWYRQuestion.players_required} players answered
                    </p>
                  </>
                ) : !currentWYRQuestion ? (
                  <p className="hint">Waiting for the first question...</p>
                ) : (
                  <p className="hint">All 10 rounds completed!</p>
                )}

                <div className="divider" />
                <h2>Completed rounds — Everyone's answers</h2>

                {completedWYRQuestions.length > 0 ? (
                  completedWYRQuestions.map(q => (
                    <div className="content-card" key={q.id}>
                      <h3>Round {q.round}</h3>
                      <p>{q.question}</p>

                      {(q.results || []).length > 0 ? (
                        q.results.map((r, i) => (
                          <div className="player-row" key={r.player_id || i}>
                            <strong>{r.player_name}</strong>
                            <span>
                              {r.answer === "A" ? q.option_a : q.option_b}
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="hint">
                          Answers are not available in the server response.
                        </p>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="hint">
                    Answers will appear here after everyone answers the round.
                  </p>
                )}
              </>
            )}

            {room?.game_type === "mafia" && (
              <>
                <h2>Mafia — {gameData?.phase || gameState?.phase}</h2>

                <p className="hint">Round {gameData?.round || 1}</p>

                {gameData?.winner && <h2>Winner: {gameData.winner}</h2>}

                <label>Select a living player</label>
                <select
                  value={selectedTarget}
                  onChange={e => setSelectedTarget(e.target.value)}
                >
                  <option value="">Choose player</option>
                  {alivePlayers
                    .filter(p => p.id !== myPlayer?.id)
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.player_name || p.name}
                      </option>
                    ))}
                </select>

                {gameData?.phase === "day" && (
                  <>
                    <h3>Day discussion</h3>

                    <input
                      value={actionText}
                      onChange={e => setActionText(e.target.value)}
                      placeholder="Write your discussion message"
                    />

                    <button
                      className="secondary-btn"
                      disabled={busy || !actionText.trim()}
                      onClick={sendDiscussion}
                    >
                      Send discussion
                    </button>

                    <button
                      className="primary-btn"
                      disabled={busy || !selectedTarget}
                      onClick={submitMafiaVote}
                    >
                      Vote
                    </button>
                  </>
                )}

                {gameData?.phase === "night" && myRole?.role !== "villager" && (
                  <button
                    className="primary-btn"
                    disabled={busy || !selectedTarget}
                    onClick={submitMafiaNightAction}
                  >
                    Submit night action
                  </button>
                )}

                <h3>Players</h3>
                {(gameData?.players || roomPlayers).map(p => (
                  <p key={p.id}>
                    {p.player_name || p.name} — {p.is_alive ? "Alive" : "Eliminated"}
                  </p>
                ))}

                <h3>Discussion</h3>
                {(gameData?.discussions || []).map(d => (
                  <p key={d.id}>{d.player_name}: {d.message}</p>
                ))}

                {gameData?.last_result && (
                  <div className="role-box">
                    {JSON.stringify(gameData.last_result)}
                  </div>
                )}

                {gameData?.last_night_result && (
                  <div className="role-box">
                    {JSON.stringify(gameData.last_night_result)}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="content-card">
            <h2>Players in this game</h2>

            {roomPlayers.map(p => (
              <div className="player-row" key={p.id}>
                <span className="avatar">👤</span>
                <strong>{p.displayName}</strong>
                <span className="hint">
                  {p.is_alive === false ? "Out" : "Playing"}
                </span>
              </div>
            ))}
          </div>

          {message && <p className="message">{message}</p>}
        </section>
      )}

      <footer>Made for the people who make life fun. ✦</footer>
    </main>
  );
}
