
"use client";

import { useState } from "react";

export default function Home() {
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (loading) return;

    setLoading(true);
    setMessage("");
    setSuccess(false);

    try {
      const formData = new FormData();
      formData.append("category", category);
      formData.append("description", description);
      formData.append("location", location);

      if (photo) {
        formData.append("photo", photo);
      }

      const response = await fetch(
        "http://localhost:5000/api/complaints",
        {
          method: "POST",
          body: formData,
        }
      );

      const raw = await response.text();
      console.log("Response status:", response.status);
      console.log("Response body:", raw);

      let result: any;

      try {
        result = JSON.parse(raw);
      } catch {
        throw new Error(raw || "Invalid server response");
      }

      if (!response.ok) {
        throw new Error(result.message || "Complaint submission failed");
      }

      setSuccess(true);
      setMessage(
        `Complaint #${result.complaint?.id ?? result.id} submitted successfully!` +
        (result.photoUploadError
          ? " Complaint saved, but photo upload failed: " + result.photoUploadError
          : "")
      );

      setCategory("");
      setDescription("");
      setLocation("");
      setPhoto(null);

      const fileInput = document.getElementById(
        "complaint-photo"
      ) as HTMLInputElement | null;

      if (fileInput) fileInput.value = "";

    } catch (error) {
      console.error("Submit error:", error);
      setSuccess(false);
      setMessage(
        error instanceof Error ? error.message : "Something went wrong"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <nav className="flex justify-between items-center px-8 py-5 bg-white border-b">
        <h1 className="text-2xl font-bold text-blue-700">FixMyCity AI</h1>

        <div className="flex gap-6 items-center">
          <a href="#features">Features</a>
          <a href="#about">About</a>

          <a
            href="/complaints"
            className="bg-blue-700 text-white px-5 py-2 rounded-lg"
          >
            Admin Dashboard
          </a>
        </div>
      </nav>

      <section className="max-w-6xl mx-auto px-8 py-24">
        <p className="text-blue-700 font-semibold mb-4">
          SMARTER CITIES, BETTER TOMORROW
        </p>

        <h2 className="text-5xl font-bold leading-tight max-w-2xl">
          Let's Make Our City
          <span className="text-blue-700"> Better Together.</span>
        </h2>

        <p className="text-lg text-slate-600 mt-6 max-w-xl">
          Report potholes, garbage, waterlogging and other civic problems.
          Let AI help organize complaints and make your city better.
        </p>

        <div className="flex gap-4 mt-8">
          <a
            href="#report-form"
            className="bg-blue-700 text-white px-7 py-3 rounded-lg"
          >
            Report an Issue
          </a>

          {/* Updated tracking route */}
          <a
            href="/track"
            className="border border-slate-300 px-7 py-3 rounded-lg"
          >
            Track Complaints
          </a>
        </div>
      </section>

      <section id="features" className="bg-white py-16 px-8">
        <h2 className="text-3xl font-bold text-center mb-10">
          What Can You Report?
        </h2>

        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-7 rounded-xl border">
            <div className="text-4xl mb-4">🛣️</div>
            <h3 className="text-xl font-bold">Road Problems</h3>
            <p className="text-slate-600 mt-2">
              Report potholes and damaged roads.
            </p>
          </div>

          <div className="p-7 rounded-xl border">
            <div className="text-4xl mb-4">🗑️</div>
            <h3 className="text-xl font-bold">Garbage Issues</h3>
            <p className="text-slate-600 mt-2">
              Report garbage and waste collection problems.
            </p>
          </div>

          <div className="p-7 rounded-xl border">
            <div className="text-4xl mb-4">💧</div>
            <h3 className="text-xl font-bold">Water Problems</h3>
            <p className="text-slate-600 mt-2">
              Report waterlogging and leakage.
            </p>
          </div>
        </div>
      </section>

      <section id="report-form" className="py-16 px-6 bg-blue-50">
        <div className="max-w-2xl mx-auto bg-white p-8 rounded-2xl shadow">
          <h2 className="text-3xl font-bold text-gray-800 mb-3">
            Report a City Issue
          </h2>

          <p className="text-gray-600 mb-8">
            Tell us about the problem in your area.
          </p>

          <form className="space-y-5" onSubmit={handleSubmit}>
            <div>
              <label className="block font-semibold mb-2">
                Issue Category
              </label>

              <select
                className="w-full border p-3 rounded-lg"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
              >
                <option value="">Select an issue</option>
                <option value="Pothole">Pothole</option>
                <option value="Garbage">Garbage</option>
                <option value="Waterlogging">Waterlogging</option>
                <option value="Streetlight">Broken Streetlight</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-2">
                Describe the Problem
              </label>

              <textarea
                className="w-full border p-3 rounded-lg"
                rows={4}
                placeholder="Explain the problem..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block font-semibold mb-2">
                Location
              </label>

              <input
                className="w-full border p-3 rounded-lg"
                type="text"
                placeholder="Enter area or locality"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block font-semibold mb-2">
                Upload Complaint Photo (Optional)
              </label>

              <input
                id="complaint-photo"
                className="w-full border p-3 rounded-lg"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;

                  if (file && file.size > 5 * 1024 * 1024) {
                    setMessage("Photo must be smaller than 5 MB.");
                    setPhoto(null);
                    e.target.value = "";
                    return;
                  }

                  setMessage("");
                  setPhoto(file);
                }}
              />

              <p className="text-sm text-gray-500 mt-2">
                JPG, PNG or WEBP. Maximum size: 5 MB.
              </p>

              {photo && (
                <p className="text-sm text-green-700 mt-2">
                  Selected: {photo.name}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="bg-blue-700 text-white px-7 py-3 rounded-lg disabled:opacity-50"
            >
              {loading ? "Submitting..." : "Submit Report"}
            </button>
          </form>

          {message && (
            <p
              className={`mt-5 p-3 rounded-lg ${
                success
                  ? "bg-green-50 text-green-700"
                  : "bg-red-50 text-red-700"
              }`}
            >
              {message}
            </p>
          )}
        </div>
      </section>

      <footer id="about" className="text-center py-8 text-slate-500">
        FixMyCity AI — Building Better Communities.
      </footer>
    </main>
  );
}
