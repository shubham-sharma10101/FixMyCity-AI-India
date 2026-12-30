
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ComplaintMap from "./ComplaintMap";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

type Complaint = {
  id: number;
  category: string;
  description: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  photo: string | null;
  priority: string;
  status: string;
  createdAt: string;
};

type Analysis = {
  suggestedCategory: string;
  priority: string;
  summary: string;
  method: string;
};

function normalize(value: string) {
  return value.toLowerCase().trim().replace(/\s+/g, " ");
}

function similarity(first: string, second: string) {
  const a = new Set(normalize(first).split(/\W+/).filter(Boolean));
  const b = new Set(normalize(second).split(/\W+/).filter(Boolean));

  if (a.size === 0 || b.size === 0) return 0;

  const common = [...a].filter(word => b.has(word)).length;
  return common / new Set([...a, ...b]).size;
}

export default function ComplaintsPage() {
  const router = useRouter();

  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [geocoding, setGeocoding] = useState(false);

  const [analyzing, setAnalyzing] = useState<number | null>(null);
  const [results, setResults] = useState<Record<number, Analysis>>({});

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [duplicateFilter, setDuplicateFilter] = useState("All");
  const [error, setError] = useState("");

  // CHECK ADMIN LOGIN
  async function checkAuth() {
    try {
      const response = await fetch(`${API}/api/admin/me`, {
        credentials: "include",
        cache: "no-store",
      });

      if (!response.ok) {
        router.replace("/admin-login");
        return;
      }

      setAuthenticated(true);
    } catch {
      setError("Backend server is not running.");
    } finally {
      setCheckingAuth(false);
    }
  }

  // FETCH ALL COMPLAINTS
  async function fetchComplaints() {
    try {
      setLoading(true);
      setError("");

      const response = await fetch(`${API}/api/complaints`, {
        credentials: "include",
        cache: "no-store",
      });

      if (response.status === 401) {
        router.replace("/admin-login");
        return;
      }

      if (!response.ok) {
        throw new Error("Failed to load complaints");
      }

      const data: Complaint[] = await response.json();
      setComplaints(data);
    } catch (err) {
      console.error(err);
      setError("Unable to load complaints. Check backend server.");
    } finally {
      setLoading(false);
    }
  }

  // ADMIN LOGOUT
  async function logout() {
    try {
      setLoggingOut(true);

      await fetch(`${API}/api/admin/logout`, {
        method: "POST",
        credentials: "include",
      });

      router.replace("/admin-login");
    } catch {
      setError("Logout failed. Please try again.");
      setLoggingOut(false);
    }
  }

  // LOCATE OLD COMPLAINTS
  async function geocodeMissingLocations() {
    try {
      setGeocoding(true);

      const response = await fetch(
        `${API}/api/complaints/geocode-missing`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            Accept: "application/json",
          },
        }
      );

      if (response.status === 401) {
        router.replace("/admin-login");
        return;
      }

      const responseText = await response.text();

      let data: {
        message?: string;
        located?: number;
        notFound?: number;
      };

      try {
        data = JSON.parse(responseText);
      } catch {
        console.error("Backend response:", responseText);

        throw new Error(
          `Backend returned HTML instead of JSON. HTTP status: ${response.status}. Check backend on port 5000.`
        );
      }

      if (!response.ok) {
        throw new Error(data.message || "Location processing failed");
      }

      alert(
        `Location processing complete!\nLocated: ${data.located ?? 0}\nNot found: ${data.notFound ?? 0}`
      );

      await fetchComplaints();
    } catch (err) {
      console.error("Geocoding error:", err);

      alert(
        err instanceof Error
          ? err.message
          : "Could not process older complaint locations."
      );
    } finally {
      setGeocoding(false);
    }
  }

  // UPDATE COMPLAINT STATUS
  async function updateStatus(id: number, status: string) {
    try {
      const response = await fetch(`${API}/api/complaints/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status }),
      });

      if (response.status === 401) {
        router.replace("/admin-login");
        return;
      }

      if (!response.ok) {
        throw new Error("Status update failed");
      }

      await fetchComplaints();
    } catch (err) {
      console.error(err);
      alert("Status update failed!");
    }
  }

  // ANALYZE COMPLAINT
  async function analyzeComplaint(id: number) {
    try {
      setAnalyzing(id);

      const response = await fetch(
        `${API}/api/complaints/${id}/analyze`,
        {
          method: "POST",
          credentials: "include",
        }
      );

      if (response.status === 401) {
        router.replace("/admin-login");
        return;
      }

      const data: Analysis & { message?: string } =
        await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Analysis failed");
      }

      setResults(previous => ({
        ...previous,
        [id]: data,
      }));

      await fetchComplaints();
    } catch (err) {
      console.error(err);
      alert("Complaint analysis failed!");
    } finally {
      setAnalyzing(null);
    }
  }

  // INITIAL AUTH CHECK
  useEffect(() => {
    checkAuth();
  }, []);

  // LOAD COMPLAINTS AFTER LOGIN
  useEffect(() => {
    if (authenticated) {
      fetchComplaints();
    }
  }, [authenticated]);

  // DUPLICATE DETECTION
  const duplicateIds = useMemo(() => {
    const ids = new Set<number>();

    for (let i = 0; i < complaints.length; i++) {
      for (let j = i + 1; j < complaints.length; j++) {
        const first = complaints[i];
        const second = complaints[j];

        const sameCategory =
          normalize(first.category) === normalize(second.category);

        const sameLocation =
          normalize(first.location) === normalize(second.location);

        const descriptionSimilarity = similarity(
          first.description,
          second.description
        );

        if (
          sameCategory &&
          sameLocation &&
          descriptionSimilarity >= 0.65
        ) {
          ids.add(first.id);
          ids.add(second.id);
        }
      }
    }

    return ids;
  }, [complaints]);

  // CATEGORY LIST
  const categories = [
    ...new Set(complaints.map(c => c.category)),
  ].sort();

  // SEARCH AND FILTER
  const filteredComplaints = complaints.filter(complaint => {
    const searchText = search.toLowerCase();

    const matchesSearch =
      complaint.category.toLowerCase().includes(searchText) ||
      complaint.description.toLowerCase().includes(searchText) ||
      complaint.location.toLowerCase().includes(searchText) ||
      String(complaint.id).includes(searchText);

    const matchesStatus =
      statusFilter === "All" || complaint.status === statusFilter;

    const matchesCategory =
      categoryFilter === "All" || complaint.category === categoryFilter;

    const matchesDuplicate =
      duplicateFilter === "All" ||
      (duplicateFilter === "Duplicates" &&
        duplicateIds.has(complaint.id)) ||
      (duplicateFilter === "Unique" &&
        !duplicateIds.has(complaint.id));

    return (
      matchesSearch &&
      matchesStatus &&
      matchesCategory &&
      matchesDuplicate
    );
  });

  // DASHBOARD COUNTS
  const total = complaints.length;
  const pending = complaints.filter(c => c.status === "Pending").length;
  const inProgress = complaints.filter(
    c => c.status === "In Progress"
  ).length;
  const resolved = complaints.filter(c => c.status === "Resolved").length;

  // CATEGORY ANALYTICS
  const categoryCounts = complaints.reduce<Record<string, number>>(
    (acc, complaint) => {
      acc[complaint.category] = (acc[complaint.category] || 0) + 1;
      return acc;
    },
    {}
  );

  // AUTH LOADING SCREEN
  if (checkingAuth) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-100">
        <p className="text-lg font-semibold text-gray-700">
          Checking admin login...
        </p>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-100">
        <p className="text-gray-700">
          {error || "Please log in to access the dashboard."}
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-100 p-5 md:p-10">
      <div className="max-w-6xl mx-auto">

        {/* HEADER */}
        <div className="flex justify-between items-center flex-wrap gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">
              Admin Dashboard
            </h1>
            <p className="text-gray-600 mt-2">
              Manage and analyze city complaints.
            </p>
          </div>

          <div className="flex gap-3 flex-wrap">
            <button
              onClick={fetchComplaints}
              disabled={loading}
              className="bg-blue-700 text-white px-5 py-3 rounded-lg disabled:opacity-50"
            >
              Refresh
            </button>

            <button
              onClick={geocodeMissingLocations}
              disabled={geocoding || loading}
              className="bg-emerald-700 text-white px-5 py-3 rounded-lg disabled:opacity-50"
            >
              {geocoding ? "Locating..." : "Locate Old Complaints"}
            </button>

            <Link
              href="/"
              className="bg-gray-800 text-white px-5 py-3 rounded-lg"
            >
              Home
            </Link>

            <button
              onClick={logout}
              disabled={loggingOut}
              className="bg-red-600 text-white px-5 py-3 rounded-lg disabled:opacity-50"
            >
              {loggingOut ? "Logging out..." : "Logout"}
            </button>
          </div>
        </div>

        {/* OVERVIEW */}
        <h2 className="text-xl font-bold mb-4">
          Complaint Overview
        </h2>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="bg-white p-5 rounded-xl shadow-sm">
            <p className="text-gray-600">Total Complaints</p>
            <h2 className="text-3xl font-bold text-blue-700">
              {total}
            </h2>
          </div>

          <div className="bg-white p-5 rounded-xl shadow-sm">
            <p className="text-gray-600">Pending</p>
            <h2 className="text-3xl font-bold text-yellow-600">
              {pending}
            </h2>
          </div>

          <div className="bg-white p-5 rounded-xl shadow-sm">
            <p className="text-gray-600">In Progress</p>
            <h2 className="text-3xl font-bold text-blue-600">
              {inProgress}
            </h2>
          </div>

          <div className="bg-white p-5 rounded-xl shadow-sm">
            <p className="text-gray-600">Resolved</p>
            <h2 className="text-3xl font-bold text-green-600">
              {resolved}
            </h2>
          </div>
        </div>

        {/* CATEGORY ANALYTICS */}
        <div className="bg-white rounded-xl shadow-sm p-6 mb-8">
          <h2 className="text-xl font-bold mb-5">
            Category-wise Analytics
          </h2>

          {Object.keys(categoryCounts).length === 0 ? (
            <p className="text-gray-500">
              No analytics data available.
            </p>
          ) : (
            <div className="space-y-5">
              {Object.entries(categoryCounts).map(
                ([category, count]) => (
                  <div key={category}>
                    <div className="flex justify-between mb-2">
                      <span className="font-medium">{category}</span>
                      <span className="font-semibold">{count}</span>
                    </div>

                    <div className="w-full bg-gray-200 rounded-full h-3">
                      <div
                        className="bg-blue-600 h-3 rounded-full"
                        style={{
                          width: `${total ? (count / total) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* COMPLAINT MAP */}
        <section className="bg-white rounded-xl shadow-sm p-6 mb-8">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div>
              <h2 className="text-xl font-bold">
                Complaint Location Map
              </h2>
              <p className="text-sm text-gray-600 mt-1">
                Approximate locality locations. Select a marker to view complaint details.
              </p>
            </div>

            <p className="text-sm text-gray-500">
              {
                complaints.filter(
                  c => c.latitude != null && c.longitude != null
                ).length
              } mapped complaints
            </p>
          </div>

          <ComplaintMap complaints={complaints} />

          <p className="text-xs text-gray-500 mt-3">
            Map data © OpenStreetMap contributors. Locality markers are approximate, not exact addresses.
          </p>
        </section>

        {/* SEARCH AND FILTER */}
        <div className="bg-white rounded-xl shadow-sm p-6 mb-8">
          <h2 className="text-xl font-bold mb-5">
            Search & Filter Complaints
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block font-semibold mb-2">
                Search
              </label>
              <input
                type="text"
                placeholder="Search ID, category, location..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full border rounded-lg p-3"
              />
            </div>

            <div>
              <label className="block font-semibold mb-2">
                Status
              </label>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="w-full border rounded-lg p-3 bg-white"
              >
                <option value="All">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-2">
                Category
              </label>
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                className="w-full border rounded-lg p-3 bg-white"
              >
                <option value="All">All Categories</option>
                {categories.map(category => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-2">
                Duplicate Detection
              </label>
              <select
                value={duplicateFilter}
                onChange={e => setDuplicateFilter(e.target.value)}
                className="w-full border rounded-lg p-3 bg-white"
              >
                <option value="All">All Complaints</option>
                <option value="Duplicates">Possible Duplicates</option>
                <option value="Unique">Unique Complaints</option>
              </select>
            </div>
          </div>

          <div className="flex justify-between items-center flex-wrap gap-3 mt-5">
            <p className="text-gray-600">
              Showing {filteredComplaints.length} of {total} complaints
            </p>

            <button
              onClick={() => {
                setSearch("");
                setStatusFilter("All");
                setCategoryFilter("All");
                setDuplicateFilter("All");
              }}
              className="text-blue-700 font-semibold"
            >
              Clear Filters
            </button>
          </div>
        </div>

        {/* DUPLICATE DETECTION */}
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-5 mb-8">
          <h2 className="text-lg font-bold text-orange-800">
            Possible Duplicate Detection
          </h2>
          <p className="text-orange-700 mt-2">
            {duplicateIds.size} complaints are currently flagged as possible
            duplicates. Review them before taking action.
          </p>
        </div>

        {/* ALL COMPLAINTS */}
        <h2 className="text-xl font-bold mb-4">
          All Complaints
        </h2>

        {loading && (
          <p className="text-gray-600 mb-5">
            Loading complaints...
          </p>
        )}

        {error && (
          <div className="bg-red-50 text-red-700 p-4 rounded-lg mb-5">
            {error}
          </div>
        )}

        {!loading && filteredComplaints.length === 0 && (
          <div className="bg-white p-10 rounded-xl text-center">
            No matching complaints found.
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6">
          {filteredComplaints.map(complaint => (
            <div
              key={complaint.id}
              className="bg-white rounded-xl p-6 shadow-sm border"
            >
              <div className="flex justify-between items-start gap-3 mb-3">
                <h2 className="text-xl font-bold text-gray-900">
                  {complaint.category}
                </h2>

                {duplicateIds.has(complaint.id) && (
                  <span className="text-xs bg-orange-100 text-orange-800 px-3 py-2 rounded-full font-semibold">
                    Possible Duplicate
                  </span>
                )}
              </div>

              {complaint.photo && (
                <a
                  href={complaint.photo}
                  target="_blank"
                  rel="noreferrer"
                >
                  <img
                    src={complaint.photo}
                    alt="Complaint evidence"
                    className="w-full h-52 object-cover rounded-lg mb-4"
                  />
                </a>
              )}

              <p className="text-gray-700 mb-4">
                {complaint.description}
              </p>

              <p className="text-gray-600 mb-2">
                <strong>Location:</strong> {complaint.location}
              </p>

              <p className="text-gray-600 mb-2">
                <strong>Priority:</strong> {complaint.priority}
              </p>

              <p className="text-gray-600 mb-4">
                <strong>Status:</strong> {complaint.status}
              </p>

              {/* ANALYZE BUTTON */}
              <button
                onClick={() => analyzeComplaint(complaint.id)}
                disabled={analyzing === complaint.id}
                className="w-full bg-purple-700 text-white py-3 rounded-lg disabled:opacity-50"
              >
                {analyzing === complaint.id
                  ? "Analyzing..."
                  : "Analyze Complaint"}
              </button>

              {/* ANALYSIS RESULT */}
              {results[complaint.id] && (
                <div className="mt-4 p-4 bg-purple-50 rounded-lg">
                  <h3 className="font-bold text-purple-900 mb-3">
                    Smart Analysis Result
                  </h3>

                  <p className="text-gray-700 mb-2">
                    <strong>Suggested Category:</strong>{" "}
                    {results[complaint.id].suggestedCategory}
                  </p>

                  <p className="text-gray-700 mb-2">
                    <strong>Suggested Priority:</strong>{" "}
                    {results[complaint.id].priority}
                  </p>

                  <p className="text-gray-700 mb-2">
                    <strong>Summary:</strong>{" "}
                    {results[complaint.id].summary}
                  </p>

                  <p className="text-xs text-gray-500 mt-3">
                    {results[complaint.id].method}
                  </p>
                </div>
              )}

              {/* UPDATE STATUS */}
              <label className="block font-semibold text-gray-700 mt-5 mb-2">
                Update Status
              </label>

              <select
                value={complaint.status}
                onChange={e =>
                  updateStatus(complaint.id, e.target.value)
                }
                className="w-full border rounded-lg p-3 bg-white"
              >
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
              </select>

              <p className="text-gray-400 text-sm mt-4">
                Complaint ID: #{complaint.id}
              </p>

              <p className="text-gray-400 text-sm mt-1">
                {new Date(complaint.createdAt).toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
