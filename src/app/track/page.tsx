
"use client";

import { useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

type Complaint = {
  id: number;
  category: string;
  description: string;
  location: string;
  status: string;
  priority: string;
  createdAt: string;
};

export default function TrackComplaint() {
  const [complaintId, setComplaintId] = useState("");
  const [complaint, setComplaint] = useState<Complaint | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleTrack(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setComplaint(null);
    setError("");

    const id = complaintId.trim();

    if (!/^[1-9]\d*$/.test(id)) {
      setError("Please enter a valid complaint ID.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(
        `${API}/api/track/${encodeURIComponent(id)}`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Complaint not found.");
      }

      setComplaint(data.complaint);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to track complaint."
      );
    } finally {
      setLoading(false);
    }
  }

  const statusColor =
    complaint?.status === "Resolved"
      ? "bg-green-100 text-green-800"
      : complaint?.status === "In Progress"
      ? "bg-blue-100 text-blue-800"
      : "bg-yellow-100 text-yellow-800";

  return (
    <main className="min-h-screen bg-gray-100 px-5 py-12">
      <div className="max-w-2xl mx-auto">

        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900">
            FixMyCity AI
          </h1>
          <p className="text-gray-600 mt-2">
            Track your civic complaint
          </p>
        </div>

        <div className="bg-white rounded-2xl shadow-lg p-7">
          <h2 className="text-xl font-bold mb-2">
            Track Complaint Status
          </h2>

          <p className="text-gray-500 text-sm mb-6">
            Enter the Complaint ID received after submitting your complaint.
          </p>

          <form onSubmit={handleTrack} className="space-y-4">
            <input
              type="number"
              min="1"
              required
              value={complaintId}
              onChange={(e) => setComplaintId(e.target.value)}
              placeholder="Enter Complaint ID"
              className="w-full border border-gray-300 rounded-lg p-3 outline-none focus:ring-2 focus:ring-blue-500"
            />

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-blue-700 text-white font-semibold py-3 rounded-lg hover:bg-blue-800 disabled:opacity-50"
            >
              {loading ? "Searching..." : "Track Complaint"}
            </button>
          </form>

          {error && (
            <div className="mt-5 bg-red-50 text-red-700 p-4 rounded-lg">
              {error}
            </div>
          )}

          {complaint && (
            <div className="mt-7 border border-gray-200 rounded-xl p-5">
              <div className="flex justify-between items-center gap-3 mb-5">
                <h3 className="text-lg font-bold">
                  Complaint #{complaint.id}
                </h3>

                <span className={`px-3 py-1 rounded-full text-sm font-semibold ${statusColor}`}>
                  {complaint.status}
                </span>
              </div>

              <div className="space-y-4 text-sm">
                <div>
                  <p className="text-gray-500">Category</p>
                  <p className="font-semibold">{complaint.category}</p>
                </div>

                <div>
                  <p className="text-gray-500">Description</p>
                  <p className="font-semibold">{complaint.description}</p>
                </div>

                <div>
                  <p className="text-gray-500">Location</p>
                  <p className="font-semibold">{complaint.location}</p>
                </div>

                <div>
                  <p className="text-gray-500">Priority</p>
                  <p className="font-semibold">{complaint.priority}</p>
                </div>

                <div>
                  <p className="text-gray-500">Submitted On</p>
                  <p className="font-semibold">
                    {new Date(complaint.createdAt).toLocaleString("en-IN")}
                  </p>
                </div>
              </div>

              <div className="mt-6 bg-gray-50 rounded-lg p-4">
                <p className="font-semibold mb-3">Complaint Progress</p>

                <div className="flex items-center justify-between gap-1 text-xs sm:text-sm">
                  <span className={`font-semibold ${complaint.status === "Pending" || complaint.status === "In Progress" || complaint.status === "Resolved" ? "text-blue-700" : "text-gray-400"}`}>
                    Pending
                  </span>
                  <span className={`font-semibold ${complaint.status === "In Progress" || complaint.status === "Resolved" ? "text-blue-700" : "text-gray-400"}`}>
                    In Progress
                  </span>
                  <span className={`font-semibold ${complaint.status === "Resolved" ? "text-green-700" : "text-gray-400"}`}>
                    Resolved
                  </span>
                </div>

                <div className="mt-3 h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      complaint.status === "Resolved"
                        ? "w-full bg-green-500"
                        : complaint.status === "In Progress"
                        ? "w-2/3 bg-blue-500"
                        : "w-1/3 bg-yellow-500"
                    }`}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-gray-500 text-sm mt-6">
          FixMyCity AI – Making cities better, one complaint at a time.
        </p>
      </div>
    </main>
  );
}
